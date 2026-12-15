import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { ROLES_KEY, type AuthenticatedUser } from "./security.decorators.js";
import { AuthService } from "../auth/auth.service.js";

function sessionCookie(request: Request): string | null {
  const cookie = request.headers.cookie
    ?.split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith("autopilot_session="));
  if (!cookie) return null;
  const value = cookie.slice("autopilot_session=".length);
  return /^[A-Za-z0-9_-]{40,60}$/.test(value) ? value : null;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();
    const token = sessionCookie(request);
    if (!token) throw new UnauthorizedException("Sign in to continue.");
    const user = await this.auth.userForToken(token);
    if (!user)
      throw new UnauthorizedException(
        "Your session has expired. Sign in again.",
      );
    request.user = user;
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required?.length) return true;
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();
    if (!request.user || !required.includes(request.user.role))
      throw new ForbiddenException("Your role cannot perform this action.");
    return true;
  }
}
