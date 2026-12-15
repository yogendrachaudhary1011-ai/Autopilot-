import { ForbiddenException, Injectable, NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";

const mutatingMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

@Injectable()
export class CsrfMiddleware implements NestMiddleware {
  use(request: Request, _response: Response, next: NextFunction): void {
    if (!mutatingMethods.has(request.method)) return next();
    const origin = request.headers.origin;
    const expected = process.env.WEB_ORIGIN ?? "http://localhost:3000";
    if (origin && origin !== expected)
      throw new ForbiddenException("Request origin is not allowed.");
    if (!origin && request.headers["sec-fetch-site"] === "cross-site")
      throw new ForbiddenException("Cross-site state changes are not allowed.");
    return next();
  }
}
