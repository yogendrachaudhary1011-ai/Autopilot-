import {
  createHash,
  randomBytes,
  scrypt as nodeScrypt,
  timingSafeEqual,
} from "node:crypto";
import {
  ConflictException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type {
  AdminUserCreate,
  AdminUserUpdate,
} from "../../../../packages/contracts/src/index.js";
import { QueueService } from "../automations/queue.service.js";
import type { Role } from "../../../../packages/contracts/src/index.js";
import { prisma } from "../../../../packages/database/src/index.js";
import type { AuthenticatedUser } from "../common/security.decorators.js";

const sessionLifetimeMs = 14 * 24 * 60 * 60 * 1000;
const dummyHash = `scrypt$32768$8$1$${Buffer.alloc(16).toString("base64url")}$${Buffer.alloc(64).toString("base64url")}`;
const failedLoginTtlSeconds = 15 * 60;

function deriveKey(
  password: string,
  salt: Buffer,
  length: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    nodeScrypt(
      password,
      salt,
      length,
      { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 },
      (error, derived) => {
        if (error) reject(error);
        else resolve(derived);
      },
    );
  });
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await deriveKey(password, salt, 64);
  return `scrypt$32768$8$1$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

async function verifyPassword(
  password: string,
  encoded: string,
): Promise<boolean> {
  const [algorithm, n, r, p, saltText, expectedText] = encoded.split("$");
  if (
    algorithm !== "scrypt" ||
    n !== "32768" ||
    r !== "8" ||
    p !== "1" ||
    !saltText ||
    !expectedText
  )
    return false;
  try {
    const expected = Buffer.from(expectedText, "base64url");
    const actual = await deriveKey(
      password,
      Buffer.from(saltText, "base64url"),
      expected.length,
    );
    return (
      actual.length === expected.length && timingSafeEqual(actual, expected)
    );
  } catch {
    return false;
  }
}

@Injectable()
export class AuthService {
  constructor(private readonly queue: QueueService) {}

  async setupStatus(): Promise<{ setupRequired: boolean }> {
    return { setupRequired: (await prisma.user.count()) === 0 };
  }

  async createInitialAdmin(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ token: string; user: AuthenticatedUser }> {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await hashPassword(input.password);
    const created = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(827401291)`;
      if (await tx.user.count())
        throw new ConflictException(
          "Initial administrator setup has already been completed.",
        );
      const workspace = await tx.workspace.create({
        data: { name: `${input.name.trim()}'s workspace` },
      });
      const user = await tx.user.create({
        data: {
          workspaceId: workspace.id,
          name: input.name.trim(),
          email,
          passwordHash,
          role: "ADMIN",
        },
      });
      await tx.auditLog.create({
        data: {
          workspaceId: workspace.id,
          actorId: user.id,
          action: "auth.initial_admin_created",
          subjectType: "user",
          subjectId: user.id,
        },
      });
      return user;
    });
    const token = await this.createSession(created.id);
    return { token, user: this.toUser(created) };
  }

  async login(
    emailInput: string,
    password: string,
    ip: string,
  ): Promise<{ token: string; user: AuthenticatedUser }> {
    const email = emailInput.trim().toLowerCase();
    const [ipFailures, emailFailures] = await this.loginFailureCounts(
      ip,
      email,
    );
    if (ipFailures >= 40 || emailFailures >= 8)
      throw new HttpException("Too many login attempts. Try again later.", 429);
    const user = await prisma.user.findUnique({ where: { email } });
    const valid = await verifyPassword(
      password,
      user?.passwordHash ?? dummyHash,
    );
    if (!user || !valid || user.disabledAt) {
      await this.recordLoginFailure(ip, email);
      throw new UnauthorizedException("Email or password is incorrect.");
    }
    await this.queue.connection.del(this.loginKey("email", email));
    const token = await this.createSession(user.id);
    return { token, user: this.toUser(user) };
  }

  async logout(token: string | null): Promise<void> {
    if (!token) return;
    await prisma.session.updateMany({
      where: { tokenHash: hashToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async changePassword(
    user: AuthenticatedUser,
    currentPassword: string,
    newPassword: string,
    currentToken: string | null,
  ): Promise<{ updated: true }> {
    const record = await prisma.user.findFirst({
      where: { id: user.id, workspaceId: user.workspaceId, disabledAt: null },
      select: { passwordHash: true },
    });
    if (
      !record ||
      !(await verifyPassword(currentPassword, record.passwordHash))
    ) {
      throw new UnauthorizedException("Current password is incorrect.");
    }
    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction(async (tx) => {
      await tx.user.updateMany({
        where: { id: user.id, workspaceId: user.workspaceId },
        data: { passwordHash },
      });
      await tx.session.updateMany({
        where: {
          userId: user.id,
          user: { workspaceId: user.workspaceId },
          revokedAt: null,
          ...(currentToken
            ? { tokenHash: { not: hashToken(currentToken) } }
            : {}),
        },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          workspaceId: user.workspaceId,
          actorId: user.id,
          action: "auth.password_changed",
          subjectType: "user",
          subjectId: user.id,
        },
      });
    });
    return { updated: true };
  }

  async listWorkspaceUsers(user: AuthenticatedUser) {
    return prisma.user.findMany({
      where: { workspaceId: user.workspaceId },
      orderBy: [{ createdAt: "asc" }, { email: "asc" }],
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        disabledAt: true,
        createdAt: true,
      },
    });
  }

  async createWorkspaceUser(actor: AuthenticatedUser, input: AdminUserCreate) {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await hashPassword(input.password);
    try {
      return await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            workspaceId: actor.workspaceId,
            name: input.name.trim(),
            email,
            passwordHash,
            role: input.role,
          },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            disabledAt: true,
            createdAt: true,
          },
        });
        await tx.auditLog.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.id,
            action: "admin.user_created",
            subjectType: "user",
            subjectId: created.id,
            metadata: { role: created.role },
          },
        });
        return created;
      });
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "P2002"
      ) {
        throw new ConflictException("A user with this email already exists.");
      }
      throw error;
    }
  }

  async updateWorkspaceUser(
    actor: AuthenticatedUser,
    id: string,
    input: AdminUserUpdate,
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${actor.workspaceId}, 827401292))
      `;
      const target = await tx.user.findFirst({
        where: { id, workspaceId: actor.workspaceId },
        select: { id: true, role: true, disabledAt: true },
      });
      if (!target) return null;
      if (
        target.id === actor.id &&
        (input.disabled === true ||
          (input.role !== undefined && input.role !== "ADMIN"))
      ) {
        throw new ConflictException(
          "You cannot disable or demote your own administrator account here.",
        );
      }
      const removesEnabledAdmin =
        target.role === "ADMIN" &&
        target.disabledAt === null &&
        (input.disabled === true ||
          (input.role !== undefined && input.role !== "ADMIN"));
      if (removesEnabledAdmin) {
        const adminCount = await tx.user.count({
          where: {
            workspaceId: actor.workspaceId,
            role: "ADMIN",
            disabledAt: null,
          },
        });
        if (adminCount <= 1)
          throw new ConflictException(
            "The last enabled administrator cannot be disabled or demoted.",
          );
      }
      const updated = await tx.user.updateMany({
        where: { id, workspaceId: actor.workspaceId },
        data: {
          ...(input.role !== undefined ? { role: input.role } : {}),
          ...(input.disabled !== undefined
            ? { disabledAt: input.disabled ? new Date() : null }
            : {}),
        },
      });
      if (!updated.count) return null;
      if (input.disabled === true) {
        await tx.session.updateMany({
          where: {
            userId: id,
            user: { workspaceId: actor.workspaceId },
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
      }
      const saved = await tx.user.findFirst({
        where: { id, workspaceId: actor.workspaceId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          disabledAt: true,
          createdAt: true,
        },
      });
      await tx.auditLog.create({
        data: {
          workspaceId: actor.workspaceId,
          actorId: actor.id,
          action:
            input.disabled === undefined
              ? "admin.user_role_updated"
              : input.disabled
                ? "admin.user_disabled"
                : "admin.user_enabled",
          subjectType: "user",
          subjectId: id,
          metadata: {
            ...(input.role !== undefined ? { role: input.role } : {}),
            ...(input.disabled !== undefined
              ? { disabled: input.disabled }
              : {}),
          },
        },
      });
      return saved;
    });
  }

  async userForToken(token: string): Promise<AuthenticatedUser | null> {
    const session = await prisma.session.findFirst({
      where: {
        tokenHash: hashToken(token),
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { disabledAt: null },
      },
      select: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            role: true,
            workspaceId: true,
          },
        },
      },
    });
    return session ? this.toUser(session.user) : null;
  }

  private async createSession(userId: string): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    await prisma.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + sessionLifetimeMs),
      },
    });
    return token;
  }

  private toUser(user: {
    id: string;
    email: string;
    name: string;
    role: Role;
    workspaceId: string;
  }): AuthenticatedUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      workspaceId: user.workspaceId,
    };
  }

  private loginKey(scope: "ip" | "email", value: string): string {
    return `autopilot:login-failures:${scope}:${createHash("sha256")
      .update(value || "unknown")
      .digest("hex")}`;
  }

  private async loginFailureCounts(
    ip: string,
    email: string,
  ): Promise<[number, number]> {
    const [ipCount, emailCount] = await this.queue.connection.mget(
      this.loginKey("ip", ip),
      this.loginKey("email", email),
    );
    return [Number(ipCount ?? 0), Number(emailCount ?? 0)];
  }

  private async recordLoginFailure(ip: string, email: string): Promise<void> {
    const script = `for i = 1, #KEYS do local count = redis.call('INCR', KEYS[i]); if count == 1 then redis.call('EXPIRE', KEYS[i], ARGV[1]); end; end; return 1`;
    await this.queue.connection.eval(
      script,
      2,
      this.loginKey("ip", ip),
      this.loginKey("email", email),
      String(failedLoginTtlSeconds),
    );
  }
}
