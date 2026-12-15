import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Ip,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import {
  changePasswordSchema,
  loginInputSchema,
  setupInputSchema,
} from "../../../../packages/contracts/src/index.js";
import { SessionGuard } from "../common/auth.guard.js";
import {
  CurrentUser,
  type AuthenticatedUser,
} from "../common/security.decorators.js";
import { AuthService } from "./auth.service.js";

function setSessionCookie(response: Response, token: string): void {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.setHeader(
    "Set-Cookie",
    `autopilot_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=1209600${secure}`,
  );
}

function clearSessionCookie(response: Response): void {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.setHeader(
    "Set-Cookie",
    `autopilot_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`,
  );
}

function readSessionToken(request: Request): string | null {
  const item = request.headers.cookie
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith("autopilot_session="));
  if (!item) return null;
  const token = item.slice("autopilot_session=".length);
  return /^[A-Za-z0-9_-]{40,60}$/.test(token) ? token : null;
}

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get("setup/status")
  setupStatus(): Promise<{ setupRequired: boolean }> {
    return this.auth.setupStatus();
  }

  @Post("setup")
  async setup(
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ user: AuthenticatedUser }> {
    const parsed = setupInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const result = await this.auth.createInitialAdmin(parsed.data);
    setSessionCookie(response, result.token);
    return { user: result.user };
  }

  @Post("auth/login")
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Ip() ip: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ user: AuthenticatedUser }> {
    const parsed = loginInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const result = await this.auth.login(
      parsed.data.email,
      parsed.data.password,
      ip,
    );
    setSessionCookie(response, result.token);
    return { user: result.user };
  }

  @Get("auth/me")
  @UseGuards(SessionGuard)
  me(@CurrentUser() user: AuthenticatedUser): { user: AuthenticatedUser } {
    return { user };
  }

  @Post("auth/logout")
  @HttpCode(204)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(readSessionToken(request));
    clearSessionCookie(response);
  }

  @Post("auth/password")
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() request: Request,
  ): Promise<{ updated: true }> {
    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.auth.changePassword(
      user,
      parsed.data.currentPassword,
      parsed.data.newPassword,
      readSessionToken(request),
    );
  }
}
