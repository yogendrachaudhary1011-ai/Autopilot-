import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createReadStream, existsSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { prisma } from "../../../../packages/database/src/index.js";
import type { AuthenticatedUser } from "../common/security.decorators.js";
import { QueueService } from "../automations/queue.service.js";

const artifactRoot = resolve(process.env.ARTIFACTS_DIR ?? "./artifacts");

@Injectable()
export class ExecutionService {
  constructor(private readonly queue: QueueService) {}

  async list(
    user: AuthenticatedUser,
    pageText?: string,
    pageSizeText?: string,
  ) {
    const page = Math.max(1, Number(pageText ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(pageSizeText ?? 25)));
    if (!Number.isSafeInteger(page) || !Number.isSafeInteger(pageSize))
      throw new BadRequestException("Page values must be integers.");
    const where = { workspaceId: user.workspaceId };
    const [items, total] = await prisma.$transaction([
      prisma.execution.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          artifacts: {
            select: { id: true, kind: true, sizeBytes: true, createdAt: true },
          },
          automation: { select: { id: true, name: true } },
        },
      }),
      prisma.execution.count({ where }),
    ]);
    return { items, page, pageSize, total };
  }

  async get(user: AuthenticatedUser, id: string) {
    const item = await prisma.execution.findFirst({
      where: { id, workspaceId: user.workspaceId },
      include: {
        artifacts: {
          select: { id: true, kind: true, sizeBytes: true, createdAt: true },
        },
        automation: { select: { id: true, name: true } },
      },
    });
    if (!item) throw new NotFoundException("Execution was not found.");
    return item;
  }

  async transition(
    user: AuthenticatedUser,
    id: string,
    action: "pause" | "resume" | "stop",
  ) {
    const existing = await prisma.execution.findFirst({
      where: { id, workspaceId: user.workspaceId },
    });
    if (!existing) throw new NotFoundException("Execution was not found.");
    const transitions = {
      pause: {
        from: ["QUEUED", "STARTING", "RUNNING", "RESUMING"] as const,
        to: "PAUSING" as const,
      },
      resume: { from: ["PAUSED", "PAUSING"] as const, to: "RESUMING" as const },
      stop: {
        from: [
          "QUEUED",
          "STARTING",
          "RUNNING",
          "PAUSING",
          "PAUSED",
          "RESUMING",
        ] as const,
        to: "CANCELLED" as const,
      },
    };
    const transition = transitions[action];
    if (action === "pause" && existing.status === "QUEUED") {
      const changed = await prisma.execution.updateMany({
        where: { id, workspaceId: user.workspaceId, status: "QUEUED" },
        data: { status: "PAUSED" },
      });
      if (changed.count) {
        await prisma.auditLog.create({
          data: {
            workspaceId: user.workspaceId,
            actorId: user.id,
            action: "execution.pause",
            subjectType: "execution",
            subjectId: id,
          },
        });
        return this.get(user, id);
      }
    }
    if (
      action === "resume" &&
      existing.status === "PAUSED" &&
      !existing.leaseOwner
    ) {
      if (!existing.automationId)
        throw new BadRequestException(
          "This execution cannot be resumed because its automation was removed.",
        );
      const changed = await prisma.execution.updateMany({
        where: {
          id,
          workspaceId: user.workspaceId,
          status: "PAUSED",
          leaseOwner: null,
        },
        data: { status: "QUEUED" },
      });
      if (changed.count) {
        try {
          const jobId = `${id}-resume-${Date.now()}`;
          await this.queue.enqueue(
            {
              executionId: id,
              automationId: existing.automationId,
              workspaceId: user.workspaceId,
            },
            jobId,
          );
          await prisma.execution.update({ where: { id }, data: { jobId } });
        } catch {
          await prisma.execution.updateMany({
            where: { id, status: "QUEUED" },
            data: {
              status: "FAILED",
              completedAt: new Date(),
              errorCode: "QUEUE_UNAVAILABLE",
              errorMessage: "The worker queue was unavailable while resuming.",
            },
          });
          throw new BadRequestException(
            "The worker queue is unavailable. The failed resume attempt was recorded.",
          );
        }
        await prisma.auditLog.create({
          data: {
            workspaceId: user.workspaceId,
            actorId: user.id,
            action: "execution.resume",
            subjectType: "execution",
            subjectId: id,
          },
        });
        return this.get(user, id);
      }
    }
    const result = await prisma.execution.updateMany({
      where: {
        id,
        workspaceId: user.workspaceId,
        status: { in: [...transition.from] },
      },
      data: {
        status: transition.to,
        ...(action === "stop" ? { completedAt: new Date() } : {}),
      },
    });
    if (result.count === 0)
      throw new BadRequestException(
        `Execution cannot be ${action}d from ${existing.status.toLowerCase()}.`,
      );
    await prisma.auditLog.create({
      data: {
        workspaceId: user.workspaceId,
        actorId: user.id,
        action: `execution.${action}`,
        subjectType: "execution",
        subjectId: id,
      },
    });
    return this.get(user, id);
  }

  async artifact(
    user: AuthenticatedUser,
    executionId: string,
    artifactId: string,
  ) {
    const artifact = await prisma.artifact.findFirst({
      where: {
        id: artifactId,
        executionId,
        execution: { workspaceId: user.workspaceId },
      },
    });
    if (!artifact) throw new NotFoundException("Artifact was not found.");
    const path = resolve(artifactRoot, artifact.path);
    const relativePath = relative(artifactRoot, path);
    if (
      !relativePath ||
      relativePath.startsWith("..") ||
      isAbsolute(relativePath) ||
      !existsSync(path)
    )
      throw new NotFoundException("Artifact file is unavailable.");
    return {
      stream: createReadStream(path),
      name: `${artifact.id}.png`,
      size: artifact.sizeBytes,
    };
  }
}
