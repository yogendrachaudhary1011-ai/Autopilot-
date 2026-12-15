import { Controller, Get, NotFoundException } from "@nestjs/common";
import { isDevelopmentLocalFixture } from "../../../../packages/security/src/index.js";

@Controller("fixture")
export class FixtureController {
  @Get("url")
  url(): { url: string } {
    const url = new URL("http://localhost:3002/demo-fixture");
    if (!isDevelopmentLocalFixture(url)) throw new NotFoundException();
    return { url: url.href };
  }
}
