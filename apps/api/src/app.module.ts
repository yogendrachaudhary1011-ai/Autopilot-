import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { AuthController } from "./auth/auth.controller.js";
import { AuthService } from "./auth/auth.service.js";
import { SessionGuard, RolesGuard } from "./common/auth.guard.js";
import { CsrfMiddleware } from "./common/csrf.middleware.js";
import { DatabaseLifecycle } from "./common/database.lifecycle.js";
import { AutomationsController } from "./automations/automations.controller.js";
import { AutomationService } from "./automations/automation.service.js";
import { QueueService } from "./automations/queue.service.js";
import { ExecutionGateway } from "./executions/execution.gateway.js";
import { ExecutionService } from "./executions/execution.service.js";
import { ExecutionsController } from "./executions/executions.controller.js";
import { HealthController } from "./health/health.controller.js";
import { FixtureController } from "./health/fixture.controller.js";
import { WorkflowsController } from "./workflows/workflows.controller.js";
import { SchedulesController } from "./schedules/schedules.controller.js";
import { AdminUsersController } from "./admin/users.controller.js";

@Module({
  controllers: [
    AuthController,
    AutomationsController,
    ExecutionsController,
    HealthController,
    FixtureController,
    WorkflowsController,
    SchedulesController,
    AdminUsersController,
  ],
  providers: [
    AuthService,
    SessionGuard,
    RolesGuard,
    CsrfMiddleware,
    DatabaseLifecycle,
    QueueService,
    AutomationService,
    ExecutionService,
    ExecutionGateway,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CsrfMiddleware).forRoutes("*");
  }
}
