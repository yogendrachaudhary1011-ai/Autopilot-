import { Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import {
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from "@nestjs/websockets";
import type { Server, Socket } from "socket.io";
import { Redis } from "ioredis";
import { prisma } from "../../../../packages/database/src/index.js";
import { AuthService } from "../auth/auth.service.js";

type SocketUser = { id: string; workspaceId: string; role: string };
type ExecutionEvent = {
  workspaceId: string;
  executionId: string;
  event: string;
  payload: Record<string, unknown>;
};

function readCookie(header: string | undefined, name: string): string | null {
  const item = header
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${name}=`));
  return item ? item.slice(name.length + 1) : null;
}

@WebSocketGateway({
  namespace: "/events",
  cors: {
    origin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
    credentials: true,
  },
})
export class ExecutionGateway implements OnModuleInit, OnModuleDestroy {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger(ExecutionGateway.name);
  private subscriber: Redis | null = null;

  constructor(private readonly auth: AuthService) {}

  async onModuleInit(): Promise<void> {
    this.subscriber = new Redis(
      process.env.REDIS_URL ?? "redis://localhost:6379",
      { maxRetriesPerRequest: null },
    );
    await this.subscriber.subscribe("autopilot:events");
    this.subscriber.on("message", (_channel, message) => {
      try {
        const event = JSON.parse(message) as ExecutionEvent;
        if (
          typeof event.workspaceId !== "string" ||
          typeof event.executionId !== "string" ||
          typeof event.event !== "string"
        )
          return;
        this.server
          .to(this.room(event.workspaceId, event.executionId))
          .emit(event.event, {
            ...event.payload,
            executionId: event.executionId,
          });
      } catch {
        this.logger.warn("Dropped an invalid worker event.");
      }
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subscriber) await this.subscriber.quit();
  }

  async handleConnection(client: Socket): Promise<void> {
    const token = readCookie(
      client.handshake.headers.cookie,
      "autopilot_session",
    );
    if (!token || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
      client.disconnect(true);
      return;
    }
    const user = await this.auth.userForToken(token);
    if (!user) {
      client.disconnect(true);
      return;
    }
    client.data.user = user satisfies SocketUser;
  }

  @SubscribeMessage("execution:join")
  async join(
    client: Socket,
    payload: { id?: unknown },
  ): Promise<{ joined: boolean }> {
    const user = client.data.user as SocketUser | undefined;
    if (!user || typeof payload?.id !== "string" || payload.id.length > 80)
      throw new WsException("Invalid execution room.");
    const exists = await prisma.execution.findFirst({
      where: { id: payload.id, workspaceId: user.workspaceId },
      select: { id: true },
    });
    if (!exists) throw new WsException("Execution was not found.");
    await client.join(this.room(user.workspaceId, payload.id));
    return { joined: true };
  }

  private room(workspaceId: string, executionId: string): string {
    return `workspace:${workspaceId}:execution:${executionId}`;
  }
}
