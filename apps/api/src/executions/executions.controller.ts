import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { SessionGuard, RolesGuard } from "../common/auth.guard.js";
import {
  CurrentUser,
  Roles,
  type AuthenticatedUser,
} from "../common/security.decorators.js";
import { ExecutionService } from "./execution.service.js";

@Controller("executions")
@UseGuards(SessionGuard, RolesGuard)
export class ExecutionsController {
  constructor(private readonly executions: ExecutionService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    return this.executions.list(user, page, pageSize);
  }

  @Get(":id")
  get(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.executions.get(user, id);
  }

  @Post(":id/pause")
  @Roles("ADMIN", "OPERATOR")
  pause(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.executions.transition(user, id, "pause");
  }

  @Post(":id/resume")
  @Roles("ADMIN", "OPERATOR")
  resume(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.executions.transition(user, id, "resume");
  }

  @Post(":id/stop")
  @Roles("ADMIN", "OPERATOR")
  stop(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.executions.transition(user, id, "stop");
  }

  @Get(":id/artifacts/:artifactId")
  async artifact(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Param("artifactId") artifactId: string,
    @Res() response: Response,
  ) {
    const file = await this.executions.artifact(user, id, artifactId);
    response.setHeader("Content-Type", "image/png");
    response.setHeader(
      "Content-Disposition",
      `attachment; filename="${file.name}"`,
    );
    response.setHeader("Content-Length", String(file.size));
    file.stream.pipe(response);
  }
}
