import {
  Controller,
  Get,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { availableParallelism, totalmem } from "node:os";
import { prisma } from "../../../../packages/database/src/index.js";
import { SessionGuard } from "../common/auth.guard.js";
import type { AuthenticatedUser } from "../common/security.decorators.js";
import { CurrentUser } from "../common/security.decorators.js";
import { QueueService } from "../automations/queue.service.js";

const cpuAtStart = process.cpuUsage();
const startedAt = process.hrtime.bigint();

@Controller("health")
export class HealthController {
  constructor(private readonly queue: QueueService) {}

  @Get()
  async health() {
    try {
      await prisma.$queryRaw`SELECT 1`;
      const redis = await this.queue.getHealth();
      return {
        status: "ok",
        database: "connected",
        queue: "connected",
        workerAvailable: redis.workerAvailable,
        timestamp: new Date().toISOString(),
      };
    } catch {
      throw new ServiceUnavailableException({
        status: "degraded",
        database: "unknown",
        queue: "unknown",
      });
    }
  }

  @Get("metrics")
  @UseGuards(SessionGuard)
  async metrics(@CurrentUser() user: AuthenticatedUser) {
    const since = new Date(Date.now() - 24 * 60 * 60_000);
    const where = { workspaceId: user.workspaceId, createdAt: { gte: since } };
    const [
      active,
      queued,
      completed,
      failures,
      schedules,
      recentActivity,
      recentFailures,
      durations,
      queue,
    ] = await Promise.all([
      prisma.execution.count({
        where: {
          ...where,
          status: {
            in: ["STARTING", "RUNNING", "PAUSING", "PAUSED", "RESUMING"],
          },
        },
      }),
      prisma.execution.count({ where: { ...where, status: "QUEUED" } }),
      prisma.execution.count({ where: { ...where, status: "COMPLETED" } }),
      prisma.execution.count({
        where: { ...where, status: { in: ["FAILED", "TIMED_OUT"] } },
      }),
      prisma.schedule.findMany({
        where: {
          workspaceId: user.workspaceId,
          enabled: true,
          nextRunAt: { not: null },
        },
        orderBy: { nextRunAt: "asc" },
        take: 5,
        include: { automation: { select: { id: true, name: true } } },
      }),
      prisma.execution.findMany({
        where: { workspaceId: user.workspaceId },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: {
          id: true,
          status: true,
          mode: true,
          createdAt: true,
          completedAt: true,
          automation: { select: { name: true } },
        },
      }),
      prisma.execution.findMany({
        where: {
          workspaceId: user.workspaceId,
          status: { in: ["FAILED", "TIMED_OUT"] },
        },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          errorCode: true,
          errorMessage: true,
          createdAt: true,
          automation: { select: { name: true } },
        },
      }),
      prisma.execution.findMany({
        where: {
          ...where,
          status: "COMPLETED",
          startedAt: { not: null },
          completedAt: { not: null },
        },
        orderBy: { completedAt: "desc" },
        take: 100,
        select: { startedAt: true, completedAt: true },
      }),
      this.queue.getHealth(),
    ]);
    const total = completed + failures;
    const averageDurationMs = durations.length
      ? Math.round(
          durations.reduce(
            (sum, entry) =>
              sum + (entry.completedAt!.getTime() - entry.startedAt!.getTime()),
            0,
          ) / durations.length,
        )
      : null;
    const cpu = process.cpuUsage(cpuAtStart);
    const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const processCpuPercent = Math.min(
      100,
      Math.round(
        ((cpu.user + cpu.system) /
          1000 /
          Math.max(1, elapsedMs) /
          Math.max(1, availableParallelism())) *
          100,
      ),
    );
    const rss = process.memoryUsage().rss;
    return {
      period: "24h",
      activeSessions: active,
      queuedTasks: queued,
      runningBrowserInstances: active,
      completedExecutions: completed,
      failedExecutions: failures,
      successRate: total ? Math.round((completed / total) * 1000) / 10 : null,
      averageExecutionDurationMs: averageDurationMs,
      processCpuPercent,
      memoryBytes: rss,
      memoryPercentOfHost: Math.round((rss / totalmem()) * 1000) / 10,
      workerAvailable: queue.workerAvailable,
      queue: queue.counts,
      upcomingSchedules: schedules,
      recentActivity,
      recentFailures,
    };
  }
}
