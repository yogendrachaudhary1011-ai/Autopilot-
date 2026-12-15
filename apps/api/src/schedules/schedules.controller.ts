import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  OnModuleInit,
  Param,
  Patch,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import {
  nextScheduledAt,
  scheduleInputSchema,
  scheduleUpdateSchema,
} from "../../../../packages/contracts/src/index.js";
import { prisma } from "../../../../packages/database/src/index.js";
import {
  CurrentUser,
  Roles,
  type AuthenticatedUser,
} from "../common/security.decorators.js";
import { RolesGuard, SessionGuard } from "../common/auth.guard.js";
import { QueueService } from "../automations/queue.service.js";

@Controller("schedules")
@UseGuards(SessionGuard, RolesGuard)
export class SchedulesController implements OnModuleInit {
  constructor(private readonly queue: QueueService) {}

  async onModuleInit(): Promise<void> {
    await prisma.schedule.updateMany({
      where: {
        enabled: true,
        automation: { OR: [{ enabled: false }, { archivedAt: { not: null } }] },
      },
      data: { enabled: false, nextRunAt: null },
    });
    const schedules = await prisma.schedule.findMany({
      where: { enabled: true, automation: { enabled: true, archivedAt: null } },
      select: {
        id: true,
        workspaceId: true,
        automationId: true,
        cron: true,
        timezone: true,
      },
    });
    for (const schedule of schedules) {
      await this.queue.upsertSchedule(
        {
          type: "scheduled-run",
          scheduleId: schedule.id,
          automationId: schedule.automationId,
          workspaceId: schedule.workspaceId,
        },
        schedule.cron,
        schedule.timezone,
      );
      await prisma.schedule.updateMany({
        where: {
          id: schedule.id,
          workspaceId: schedule.workspaceId,
          enabled: true,
        },
        data: { nextRunAt: nextScheduledAt(schedule.cron, schedule.timezone) },
      });
    }
    await this.queue.reconcileSchedules(
      new Set(schedules.map((schedule) => schedule.id)),
    );
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return prisma.schedule.findMany({
      where: { workspaceId: user.workspaceId },
      orderBy: [
        { enabled: "desc" },
        { nextRunAt: "asc" },
        { createdAt: "desc" },
      ],
      include: {
        automation: { select: { id: true, name: true, enabled: true } },
      },
    });
  }

  @Post()
  @Roles("ADMIN", "OPERATOR")
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = scheduleInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const automation = await prisma.automation.findFirst({
      where: {
        id: parsed.data.automationId,
        workspaceId: user.workspaceId,
        archivedAt: null,
        enabled: true,
      },
      select: { id: true },
    });
    if (!automation)
      throw new BadRequestException(
        "Choose an enabled automation in this workspace.",
      );
    const nextRunAt = nextScheduledAt(parsed.data.cron, parsed.data.timezone);
    const schedule = await prisma.$transaction(async (tx) => {
      const created = await tx.schedule.create({
        data: {
          workspaceId: user.workspaceId,
          automationId: automation.id,
          cron: parsed.data.cron,
          timezone: parsed.data.timezone,
          enabled: true,
          nextRunAt,
        },
      });
      await tx.auditLog.create({
        data: {
          workspaceId: user.workspaceId,
          actorId: user.id,
          action: "schedule.created",
          subjectType: "schedule",
          subjectId: created.id,
        },
      });
      return created;
    });
    try {
      await this.queue.upsertSchedule(
        {
          type: "scheduled-run",
          scheduleId: schedule.id,
          automationId: schedule.automationId,
          workspaceId: user.workspaceId,
        },
        schedule.cron,
        schedule.timezone,
      );
    } catch {
      await prisma.schedule.deleteMany({
        where: { id: schedule.id, workspaceId: user.workspaceId },
      });
      await prisma.auditLog.create({
        data: {
          workspaceId: user.workspaceId,
          actorId: user.id,
          action: "schedule.create_rolled_back",
          subjectType: "schedule",
          subjectId: schedule.id,
        },
      });
      throw new ServiceUnavailableException(
        "The schedule could not be registered with the job queue.",
      );
    }
    return { ...schedule, automation: { id: automation.id } };
  }

  @Patch(":id")
  @Roles("ADMIN", "OPERATOR")
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const parsed = scheduleUpdateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const current = await prisma.schedule.findFirst({
      where: { id, workspaceId: user.workspaceId },
      include: { automation: { select: { enabled: true, archivedAt: true } } },
    });
    if (!current) throw new NotFoundException("Schedule was not found.");
    if (
      parsed.data.enabled &&
      (!current.automation.enabled || current.automation.archivedAt)
    )
      throw new BadRequestException(
        "Enable the automation before enabling its schedule.",
      );
    const updated = await prisma.schedule.updateMany({
      where: { id, workspaceId: user.workspaceId },
      data: {
        enabled: parsed.data.enabled,
        nextRunAt: parsed.data.enabled
          ? nextScheduledAt(current.cron, current.timezone)
          : null,
      },
    });
    if (!updated.count) throw new NotFoundException("Schedule was not found.");
    await prisma.auditLog.create({
      data: {
        workspaceId: user.workspaceId,
        actorId: user.id,
        action: parsed.data.enabled ? "schedule.enabled" : "schedule.disabled",
        subjectType: "schedule",
        subjectId: id,
      },
    });
    try {
      if (parsed.data.enabled)
        await this.queue.upsertSchedule(
          {
            type: "scheduled-run",
            scheduleId: id,
            automationId: current.automationId,
            workspaceId: user.workspaceId,
          },
          current.cron,
          current.timezone,
        );
      else await this.queue.removeSchedule(id);
    } catch {
      if (parsed.data.enabled)
        await prisma.schedule.updateMany({
          where: { id, workspaceId: user.workspaceId },
          data: { enabled: false, nextRunAt: null },
        });
      throw new ServiceUnavailableException(
        "The schedule state was saved, but the job queue could not be updated.",
      );
    }
    return prisma.schedule.findFirst({
      where: { id, workspaceId: user.workspaceId },
      include: {
        automation: { select: { id: true, name: true, enabled: true } },
      },
    });
  }

  @Delete(":id")
  @Roles("ADMIN", "OPERATOR")
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
  ) {
    const deleted = await prisma.$transaction(async (tx) => {
      const existing = await tx.schedule.findFirst({
        where: { id, workspaceId: user.workspaceId },
        select: { id: true },
      });
      if (!existing) return false;
      await tx.schedule.deleteMany({
        where: { id, workspaceId: user.workspaceId },
      });
      await tx.auditLog.create({
        data: {
          workspaceId: user.workspaceId,
          actorId: user.id,
          action: "schedule.deleted",
          subjectType: "schedule",
          subjectId: id,
        },
      });
      return true;
    });
    if (!deleted) throw new NotFoundException("Schedule was not found.");
    try {
      await this.queue.removeSchedule(id);
    } catch {
      throw new ServiceUnavailableException(
        "The schedule was deleted, but the job queue could not remove its recurring trigger.",
      );
    }
    return { deleted: true };
  }
}
