import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  automationInputSchema,
  type AutomationInput,
} from "../../../../packages/contracts/src/index.js";
import { prisma } from "../../../../packages/database/src/index.js";
import {
  encryptWorkflowValues,
  isDevelopmentLocalFixture,
  redactWorkflowValues,
  validateHostAllowlist,
  validateTargetUrl,
} from "../../../../packages/security/src/index.js";
import type { AuthenticatedUser } from "../common/security.decorators.js";
import { QueueService } from "./queue.service.js";

function redactAutomation<T extends { workflow: unknown }>(item: T): T {
  return { ...item, workflow: redactWorkflowValues(item.workflow) } as T;
}

@Injectable()
export class AutomationService {
  constructor(private readonly queue: QueueService) {}

  async list(
    user: AuthenticatedUser,
    options: { search?: string; page?: number; pageSize?: number },
  ) {
    const page = Math.max(1, options.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 25));
    const where = {
      workspaceId: user.workspaceId,
      archivedAt: null,
      ...(options.search
        ? { name: { contains: options.search, mode: "insensitive" as const } }
        : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.automation.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { _count: { select: { executions: true } } },
      }),
      prisma.automation.count({ where }),
    ]);
    return { items: items.map(redactAutomation), page, pageSize, total };
  }

  async get(user: AuthenticatedUser, id: string) {
    const item = await prisma.automation.findFirst({
      where: { id, workspaceId: user.workspaceId, archivedAt: null },
      include: { _count: { select: { executions: true } } },
    });
    if (!item) throw new NotFoundException("Automation was not found.");
    return redactAutomation(item);
  }

  async create(user: AuthenticatedUser, body: unknown) {
    const input = this.parseInput(body);
    const approvedHosts = await this.validateInput(input);
    let previousWorkflow: unknown[] = [];
    if (input.sourceAutomationId) {
      const source = await prisma.automation.findFirst({
        where: { id: input.sourceAutomationId, workspaceId: user.workspaceId },
      });
      if (!source)
        throw new BadRequestException(
          "The source automation does not belong to this workspace.",
        );
      previousWorkflow = Array.isArray(source.workflow) ? source.workflow : [];
    }
    const workflow = await this.workflowSnapshot(user, input, previousWorkflow);
    const item = await prisma.automation.create({
      data: {
        workspaceId: user.workspaceId,
        createdById: user.id,
        name: input.name,
        description: input.description,
        targetUrl: input.targetUrl,
        approvedHosts,
        additionalUrls: input.additionalUrls,
        mode: input.mode,
        browser: input.browser,
        maxDurationSeconds: input.maxDurationSeconds,
        maxActions: input.maxActions,
        intervalSeconds: input.intervalSeconds,
        viewport: input.viewport as Prisma.InputJsonValue,
        workflow: workflow.nodes as Prisma.InputJsonValue,
        workflowId: workflow.id,
        enabled: input.enabled,
      },
    });
    await prisma.auditLog.create({
      data: {
        workspaceId: user.workspaceId,
        actorId: user.id,
        action: "automation.created",
        subjectType: "automation",
        subjectId: item.id,
      },
    });
    return redactAutomation(item);
  }

  async update(user: AuthenticatedUser, id: string, body: unknown) {
    const current = await prisma.automation.findFirst({
      where: { id, workspaceId: user.workspaceId, archivedAt: null },
    });
    if (!current) throw new NotFoundException("Automation was not found.");
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new BadRequestException("Expected an automation object.");
    const existing = {
      name: current.name,
      description: current.description,
      targetUrl: current.targetUrl,
      approvedHosts: current.approvedHosts,
      additionalUrls: current.additionalUrls,
      workflowId: current.workflowId,
      mode: current.mode,
      browser: current.browser,
      maxDurationSeconds: current.maxDurationSeconds,
      maxActions: current.maxActions,
      intervalSeconds: current.intervalSeconds,
      viewport: current.viewport,
      workflow: redactWorkflowValues(current.workflow),
      enabled: current.enabled,
    };
    const input = this.parseInput({
      ...existing,
      ...(body as Record<string, unknown>),
    });
    const approvedHosts = await this.validateInput(input);
    const workflow = await this.workflowSnapshot(
      user,
      input,
      Array.isArray(current.workflow) ? current.workflow : [],
    );
    const item = await prisma.automation.update({
      where: { id },
      data: {
        name: input.name,
        description: input.description,
        targetUrl: input.targetUrl,
        approvedHosts,
        additionalUrls: input.additionalUrls,
        mode: input.mode,
        browser: input.browser,
        maxDurationSeconds: input.maxDurationSeconds,
        maxActions: input.maxActions,
        intervalSeconds: input.intervalSeconds,
        viewport: input.viewport as Prisma.InputJsonValue,
        workflow: workflow.nodes as Prisma.InputJsonValue,
        workflowId: workflow.id,
        enabled: input.enabled,
      },
    });
    if (!input.enabled) await this.disableSchedules(user, item.id);
    await prisma.auditLog.create({
      data: {
        workspaceId: user.workspaceId,
        actorId: user.id,
        action: "automation.updated",
        subjectType: "automation",
        subjectId: item.id,
      },
    });
    return redactAutomation(item);
  }

  async archive(user: AuthenticatedUser, id: string): Promise<void> {
    const item = await this.get(user, id);
    await prisma.automation.update({
      where: { id: item.id },
      data: { enabled: false, archivedAt: new Date() },
    });
    await this.disableSchedules(user, item.id);
    await prisma.auditLog.create({
      data: {
        workspaceId: user.workspaceId,
        actorId: user.id,
        action: "automation.archived",
        subjectType: "automation",
        subjectId: item.id,
      },
    });
  }

  async start(user: AuthenticatedUser, id: string) {
    const item = await this.get(user, id);
    if (!item.enabled)
      throw new BadRequestException(
        "Enable this automation before starting it.",
      );
    try {
      const target = new URL(item.targetUrl);
      await validateTargetUrl(
        item.targetUrl,
        item.approvedHosts,
        isDevelopmentLocalFixture(target),
      );
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : "Target validation failed.",
      );
    }
    const execution = await prisma.$transaction(async (tx) => {
      const created = await tx.execution.create({
        data: {
          workspaceId: user.workspaceId,
          automationId: item.id,
          startedById: user.id,
          status: "QUEUED",
          mode: item.mode,
          browser: item.browser,
          targetUrl: item.targetUrl,
        },
      });
      await tx.auditLog.create({
        data: {
          workspaceId: user.workspaceId,
          actorId: user.id,
          action: "execution.requested",
          subjectType: "execution",
          subjectId: created.id,
        },
      });
      return created;
    });
    try {
      await this.queue.enqueue({
        executionId: execution.id,
        automationId: item.id,
        workspaceId: user.workspaceId,
      });
    } catch {
      await prisma.execution.update({
        where: { id: execution.id },
        data: {
          status: "FAILED",
          completedAt: new Date(),
          errorCode: "QUEUE_UNAVAILABLE",
          errorMessage: "The worker queue is unavailable.",
        },
      });
      throw new ServiceUnavailableException(
        "The worker queue is unavailable. The failed attempt was recorded.",
      );
    }
    return prisma.execution.update({
      where: { id: execution.id },
      data: { jobId: execution.id },
    });
  }

  private parseInput(body: unknown): AutomationInput {
    const parsed = automationInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return parsed.data;
  }

  private async validateInput(input: AutomationInput): Promise<string[]> {
    try {
      const approvedHosts = validateHostAllowlist(
        input.targetUrl,
        input.approvedHosts,
      );
      await validateTargetUrl(
        input.targetUrl,
        approvedHosts,
        isDevelopmentLocalFixture(new URL(input.targetUrl)),
      );
      for (const url of input.additionalUrls) {
        await validateTargetUrl(
          url,
          approvedHosts,
          isDevelopmentLocalFixture(new URL(url)),
        );
      }
      return approvedHosts;
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : "Target validation failed.",
      );
    }
  }

  private async workflowSnapshot(
    user: AuthenticatedUser,
    input: AutomationInput,
    previousWorkflow: unknown[] = [],
  ): Promise<{ id: string | null; nodes: unknown[] }> {
    if (!input.workflowId) {
      try {
        return {
          id: null,
          nodes: encryptWorkflowValues(input.workflow, previousWorkflow),
        };
      } catch (error) {
        throw new BadRequestException(
          error instanceof Error
            ? error.message
            : "Workflow value encryption failed.",
        );
      }
    }
    const workflow = await prisma.workflow.findFirst({
      where: { id: input.workflowId, workspaceId: user.workspaceId },
    });
    if (!workflow)
      throw new BadRequestException(
        "The selected workflow does not belong to this workspace.",
      );
    const nodes = Array.isArray(workflow.nodes) ? workflow.nodes : [];
    return { id: workflow.id, nodes };
  }

  private async disableSchedules(
    user: AuthenticatedUser,
    automationId: string,
  ): Promise<void> {
    const schedules = await prisma.schedule.findMany({
      where: { workspaceId: user.workspaceId, automationId, enabled: true },
      select: { id: true },
    });
    if (!schedules.length) return;
    await prisma.schedule.updateMany({
      where: { workspaceId: user.workspaceId, automationId, enabled: true },
      data: { enabled: false, nextRunAt: null },
    });
    try {
      await Promise.all(
        schedules.map((schedule) => this.queue.removeSchedule(schedule.id)),
      );
    } catch {
      throw new ServiceUnavailableException(
        "Automation state was saved, but the job queue could not remove its recurring schedules.",
      );
    }
  }
}
