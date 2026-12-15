import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { SessionGuard, RolesGuard } from "../common/auth.guard.js";
import {
  CurrentUser,
  Roles,
  type AuthenticatedUser,
} from "../common/security.decorators.js";
import { AutomationService } from "./automation.service.js";

@Controller("automations")
@UseGuards(SessionGuard, RolesGuard)
export class AutomationsController {
  constructor(private readonly automations: AutomationService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query("search") search?: string,
    @Query("page") pageText?: string,
    @Query("pageSize") pageSizeText?: string,
  ) {
    const page = pageText ? Number(pageText) : undefined;
    const pageSize = pageSizeText ? Number(pageSizeText) : undefined;
    if (
      (page !== undefined && !Number.isSafeInteger(page)) ||
      (pageSize !== undefined && !Number.isSafeInteger(pageSize))
    )
      throw new BadRequestException("Page values must be integers.");
    return this.automations.list(user, {
      ...(search ? { search: search.slice(0, 120) } : {}),
      ...(page ? { page } : {}),
      ...(pageSize ? { pageSize } : {}),
    });
  }

  @Get(":id")
  get(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.automations.get(user, id);
  }

  @Post()
  @Roles("ADMIN", "OPERATOR")
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.automations.create(user, body);
  }

  @Patch(":id")
  @Roles("ADMIN", "OPERATOR")
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.automations.update(user, id, body);
  }

  @Delete(":id")
  @Roles("ADMIN", "OPERATOR")
  async archive(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
  ) {
    await this.automations.archive(user, id);
    return { archived: true };
  }

  @Post(":id/start")
  @Roles("ADMIN", "OPERATOR")
  start(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.automations.start(user, id);
  }
}
