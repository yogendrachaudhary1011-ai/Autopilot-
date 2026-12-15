import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { pool, prisma } from "../../../../packages/database/src/index.js";

@Injectable()
export class DatabaseLifecycle implements OnModuleDestroy {
  async onModuleDestroy(): Promise<void> {
    await prisma.$disconnect();
    await pool.end();
  }
}
