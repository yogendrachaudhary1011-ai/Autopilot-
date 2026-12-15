import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
} from "@nestjs/common";
import { workflowInputSchema } from "../../../../packages/contracts/src/index.js";
import { prisma } from "../../../../packages/database/src/index.js";
import {
  encryptWorkflowValues,
  redactWorkflowValues,
} from "../../../../packages/security/src/index.js";
import {
  CurrentUser,
  Roles,
  type AuthenticatedUser,
} from "../common/security.decorators.js";
import { SessionGuard, RolesGuard } from "../common/auth.guard.js";

@Controller("workflows")
@UseGuards(SessionGuard, RolesGuard)
export class WorkflowsController {
  @Get()
  async list(@CurrentUser() user: AuthenticatedUser) {
    const workflows = await prisma.workflow.findMany({
      where: { workspaceId: user.workspaceId },
      orderBy: [{ name: "asc" }, { version: "desc" }],
    });
    return workflows.map((workflow) => ({
      ...workflow,
      nodes: redactWorkflowValues(workflow.nodes),
    }));
  }

  @Post()
  @Roles("ADMIN", "OPERATOR")
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = workflowInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const latest = await prisma.workflow.findFirst({
      where: { workspaceId: user.workspaceId, name: parsed.data.name },
      orderBy: { version: "desc" },
    });
    let nodes: unknown[];
    try {
      nodes = encryptWorkflowValues(
        parsed.data.nodes,
        latest && Array.isArray(latest.nodes) ? latest.nodes : [],
      );
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error
          ? error.message
          : "Workflow value encryption failed.",
      );
    }
    const saved = await prisma.workflow.create({
      data: {
        workspaceId: user.workspaceId,
        name: parsed.data.name,
        description: parsed.data.description,
        version: (latest?.version ?? 0) + 1,
        nodes: nodes as object[],
      },
    });
    await prisma.auditLog.create({
      data: {
        workspaceId: user.workspaceId,
        actorId: user.id,
        action: "workflow.version_created",
        subjectType: "workflow",
        subjectId: saved.id,
        metadata: { name: saved.name, version: saved.version },
      },
    });
    return { ...saved, nodes: redactWorkflowValues(saved.nodes) };
  }
}
