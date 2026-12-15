import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";

for (const candidate of [
  ".env",
  "../../.env",
  "../../../.env",
  "../../../../.env",
].map((path) => resolve(process.cwd(), path))) {
  if (existsSync(candidate)) config({ path: candidate, override: false });
}
