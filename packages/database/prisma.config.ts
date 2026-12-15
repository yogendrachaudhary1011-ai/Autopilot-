import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";
import { defineConfig } from "prisma/config";

for (const candidate of [".env", "../../.env", "../../../.env"].map((path) =>
  resolve(process.cwd(), path),
)) {
  if (existsSync(candidate)) config({ path: candidate, override: false });
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url:
      process.env.DATABASE_URL ??
      "postgresql://autopilot:autopilot_dev_only@localhost:5432/autopilot?schema=public",
  },
});
