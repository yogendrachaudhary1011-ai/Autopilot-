import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  adminUserCreateSchema,
  adminUserUpdateSchema,
} from "../../../../packages/contracts/src/index.js";
import {
  CurrentUser,
  Roles,
  type AuthenticatedUser,
} from "../common/security.decorators.js";
import { RolesGuard, SessionGuard } from "../common/auth.guard.js";
import { AuthService } from "../auth/auth.service.js";

@Controller("admin/users")
@UseGuards(SessionGuard, RolesGuard)
@Roles("ADMIN")
export class AdminUsersController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.listWorkspaceUsers(user);
  }

  @Post()
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = adminUserCreateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.auth.createWorkspaceUser(user, parsed.data);
  }

  @Patch(":id")
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const parsed = adminUserUpdateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const updated = await this.auth.updateWorkspaceUser(user, id, parsed.data);
    if (!updated) throw new NotFoundException("User was not found.");
    return updated;
  }
}
