import { z } from "zod";
import { CronExpressionParser } from "cron-parser";

export const storedWorkflowValueMarker = "__AUTOPILOT_STORED_VALUE__";

export const roleSchema = z.enum(["ADMIN", "OPERATOR", "VIEWER"]);
export const automationModeSchema = z.enum([
  "SCROLL_REFRESH",
  "DEEP_READER",
  "TAB_SWITCHING",
  "SMART_BROWSE",
  "WORKFLOW",
  "CUSTOM_LOGIC",
]);
export const browserSchema = z.enum(["CHROMIUM", "FIREFOX", "WEBKIT"]);
export const executionStatusSchema = z.enum([
  "QUEUED",
  "STARTING",
  "RUNNING",
  "PAUSING",
  "PAUSED",
  "RESUMING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
  "TIMED_OUT",
]);

export const workflowNodeSchema = z.discriminatedUnion("type", [
  z.object({
    id: z.string().min(1).max(100),
    type: z.literal("navigate"),
    url: z.string().url(),
  }),
  z.object({
    id: z.string().min(1).max(100),
    type: z.literal("click"),
    selector: z.string().min(1).max(500),
  }),
  z.object({
    id: z.string().min(1).max(100),
    type: z.literal("fill"),
    selector: z.string().min(1).max(500),
    value: z.string().max(5000),
  }),
  z.object({
    id: z.string().min(1).max(100),
    type: z.literal("wait"),
    milliseconds: z.number().int().min(0).max(30000),
  }),
  z.object({
    id: z.string().min(1).max(100),
    type: z.literal("assertText"),
    text: z.string().min(1).max(1000),
  }),
  z.object({ id: z.string().min(1).max(100), type: z.literal("screenshot") }),
  z.object({
    id: z.string().min(1).max(100),
    type: z.literal("extractText"),
    selector: z.string().max(500).optional(),
    key: z.string().min(1).max(80),
  }),
]);

export const automationInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).default(""),
    targetUrl: z.string().url(),
    approvedHosts: z.array(z.string().min(1).max(253)).min(1).max(30),
    additionalUrls: z.array(z.string().url()).max(9).default([]),
    workflowId: z.string().min(1).max(100).nullable().optional(),
    sourceAutomationId: z.string().min(1).max(100).optional(),
    mode: automationModeSchema,
    browser: browserSchema.default("CHROMIUM"),
    maxDurationSeconds: z.number().int().min(10).max(3600).default(300),
    maxActions: z.number().int().min(1).max(500).default(30),
    intervalSeconds: z.number().int().min(1).max(3600).default(30),
    viewport: z
      .object({
        width: z.number().int().min(320).max(3840).default(1365),
        height: z.number().int().min(240).max(2160).default(900),
      })
      .default({ width: 1365, height: 900 }),
    workflow: z.array(workflowNodeSchema).max(100).default([]),
    enabled: z.boolean().default(true),
  })
  .strict()
  .superRefine((input, context) => {
    if (
      (input.mode === "WORKFLOW" || input.mode === "CUSTOM_LOGIC") &&
      !input.workflowId &&
      input.workflow.length === 0
    ) {
      context.addIssue({
        code: "custom",
        path: ["workflowId"],
        message: "Select a saved workflow or add at least one workflow step.",
      });
    }
  });

export const setupInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    email: z.email().max(254),
    password: z.string().min(14).max(256),
  })
  .strict();
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(256),
    newPassword: z.string().min(14).max(256),
  })
  .strict()
  .refine((value) => value.currentPassword !== value.newPassword, {
    path: ["newPassword"],
    message: "Choose a password different from the current one.",
  });
export const loginInputSchema = z
  .object({ email: z.email().max(254), password: z.string().min(1).max(256) })
  .strict();
export const workflowInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).default(""),
    nodes: z.array(workflowNodeSchema).max(100),
  })
  .strict();
export const adminUserCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    email: z.email().max(254),
    password: z.string().min(14).max(256),
    role: roleSchema,
  })
  .strict();
export const adminUserUpdateSchema = z
  .object({
    role: roleSchema.optional(),
    disabled: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.role !== undefined || value.disabled !== undefined, {
    message: "Provide a role or disabled state to update.",
  });

const scheduleCronSchema = z
  .string()
  .trim()
  .min(9)
  .max(100)
  .regex(
    /^\S+(?:\s+\S+){4}$/,
    "Use a five-field cron expression with minute-level precision.",
  );
const scheduleTimezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Use a valid IANA timezone.");

export const scheduleInputSchema = z
  .object({
    automationId: z.string().min(1).max(100),
    cron: scheduleCronSchema,
    timezone: scheduleTimezoneSchema.default("UTC"),
  })
  .strict()
  .superRefine((value, context) => {
    try {
      CronExpressionParser.parse(value.cron, { tz: value.timezone }).next();
    } catch {
      context.addIssue({
        code: "custom",
        path: ["cron"],
        message: "The cron expression cannot produce a scheduled run.",
      });
    }
  });

export const scheduleUpdateSchema = z.object({ enabled: z.boolean() }).strict();

export function nextScheduledAt(
  cron: string,
  timezone: string,
  from = new Date(),
): Date {
  return CronExpressionParser.parse(cron, { currentDate: from, tz: timezone })
    .next()
    .toDate();
}

export type Role = z.infer<typeof roleSchema>;
export type AutomationMode = z.infer<typeof automationModeSchema>;
export type BrowserEngine = z.infer<typeof browserSchema>;
export type ExecutionStatus = z.infer<typeof executionStatusSchema>;
export type AutomationInput = z.infer<typeof automationInputSchema>;
export type WorkflowNode = z.infer<typeof workflowNodeSchema>;
export type WorkflowInput = z.infer<typeof workflowInputSchema>;
export type AdminUserCreate = z.infer<typeof adminUserCreateSchema>;
export type AdminUserUpdate = z.infer<typeof adminUserUpdateSchema>;

export const automationJobSchema = z
  .object({
    executionId: z.string().min(1),
    automationId: z.string().min(1),
    workspaceId: z.string().min(1),
  })
  .strict();
export const scheduledAutomationJobSchema = z
  .object({
    type: z.literal("scheduled-run"),
    scheduleId: z.string().min(1),
    automationId: z.string().min(1),
    workspaceId: z.string().min(1),
  })
  .strict();
export type AutomationJob = z.infer<typeof automationJobSchema>;
export type ScheduledAutomationJob = z.infer<
  typeof scheduledAutomationJobSchema
>;
export type AutomationQueueJob = AutomationJob | ScheduledAutomationJob;
