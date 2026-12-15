import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import type {
  AutomationJob,
  ScheduledAutomationJob,
} from "../../../../packages/contracts/src/index.js";

export const automationQueueName = "autopilot-executions";

@Injectable()
export class QueueService implements OnModuleDestroy {
  readonly connection: Redis;
  readonly queue: Queue<AutomationJob | ScheduledAutomationJob>;

  constructor() {
    this.connection = new Redis(
      process.env.REDIS_URL ?? "redis://localhost:6379",
      { maxRetriesPerRequest: null, enableReadyCheck: true },
    );
    this.queue = new Queue<AutomationJob | ScheduledAutomationJob>(
      automationQueueName,
      {
        connection: this.connection,
        defaultJobOptions: {
          attempts: 1,
          removeOnComplete: { count: 1000 },
          removeOnFail: { count: 2000 },
        },
      },
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
    await this.connection.quit();
  }

  async enqueue(data: AutomationJob, jobId = data.executionId): Promise<void> {
    await this.queue.add("execute", data, { jobId });
  }

  async upsertSchedule(
    data: ScheduledAutomationJob,
    cron: string,
    timezone: string,
  ): Promise<void> {
    await this.queue.upsertJobScheduler(
      `schedule-${data.scheduleId}`,
      { pattern: cron, tz: timezone },
      {
        name: "scheduled-run",
        data,
        opts: { attempts: 3, backoff: { type: "exponential", delay: 5_000 } },
      },
    );
  }

  async removeSchedule(scheduleId: string): Promise<void> {
    await this.queue.removeJobScheduler(`schedule-${scheduleId}`);
  }

  async reconcileSchedules(
    enabledScheduleIds: ReadonlySet<string>,
  ): Promise<void> {
    const schedulers = await this.queue.getJobSchedulers(0, -1);
    for (const scheduler of schedulers) {
      const id = scheduler.id;
      if (
        id?.startsWith("schedule-") &&
        !enabledScheduleIds.has(id.slice("schedule-".length))
      ) {
        await this.queue.removeJobScheduler(id);
      }
    }
  }

  async getHealth() {
    const [counts, workerHeartbeat] = await Promise.all([
      this.queue.getJobCounts(
        "waiting",
        "active",
        "delayed",
        "completed",
        "failed",
      ),
      this.connection.get("autopilot:worker:heartbeat"),
    ]);
    return {
      counts,
      workerAvailable: workerHeartbeat !== null,
      workerHeartbeat,
    };
  }
}
