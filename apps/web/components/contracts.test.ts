import { describe, expect, it } from "vitest";
import {
  adminUserCreateSchema,
  adminUserUpdateSchema,
  automationInputSchema,
  changePasswordSchema,
  nextScheduledAt,
  scheduleInputSchema,
} from "@autopilot/contracts";

describe("automation form contract", () => {
  it("accepts a bounded workflow with explicit target hosts", () => {
    const parsed = automationInputSchema.safeParse({
      name: "Check product availability",
      targetUrl: "https://shop.example.test/products/1",
      approvedHosts: ["shop.example.test"],
      mode: "WORKFLOW",
      workflow: [
        {
          id: "check-page",
          type: "navigate",
          url: "https://shop.example.test/products/1",
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects workflows without a bounded action or unknown properties", () => {
    expect(
      automationInputSchema.safeParse({
        name: "Incomplete",
        targetUrl: "https://shop.example.test",
        approvedHosts: ["shop.example.test"],
        mode: "WORKFLOW",
      }).success,
    ).toBe(false);
    expect(
      automationInputSchema.safeParse({
        name: "Unknown",
        targetUrl: "https://shop.example.test",
        approvedHosts: ["shop.example.test"],
        mode: "SMART_BROWSE",
        unexpected: true,
      }).success,
    ).toBe(false);
  });
});

describe("schedule contract", () => {
  it("accepts bounded five-field schedules with valid IANA timezones", () => {
    expect(
      scheduleInputSchema.safeParse({
        automationId: "automation-1",
        cron: "0 9 * * 1-5",
        timezone: "Asia/Kathmandu",
      }).success,
    ).toBe(true);
    expect(
      nextScheduledAt(
        "0 9 * * 1-5",
        "UTC",
        new Date("2026-12-14T08:00:00.000Z"),
      ).toISOString(),
    ).toBe("2026-12-14T09:00:00.000Z");
  });

  it("rejects invalid cron fields, second-level schedules, and unknown timezones", () => {
    expect(
      scheduleInputSchema.safeParse({
        automationId: "automation-1",
        cron: "60 * * * *",
        timezone: "UTC",
      }).success,
    ).toBe(false);
    expect(
      scheduleInputSchema.safeParse({
        automationId: "automation-1",
        cron: "* * * * * *",
        timezone: "UTC",
      }).success,
    ).toBe(false);
    expect(
      scheduleInputSchema.safeParse({
        automationId: "automation-1",
        cron: "0 9 * * 1-5",
        timezone: "Mars/Olympus",
      }).success,
    ).toBe(false);
  });
});

describe("account management contracts", () => {
  it("requires strong passwords and a known role for administrator-created users", () => {
    expect(
      adminUserCreateSchema.safeParse({
        name: "Test Operator",
        email: "operator@example.test",
        password: "a-long-example-password",
        role: "OPERATOR",
      }).success,
    ).toBe(true);
    expect(
      adminUserCreateSchema.safeParse({
        name: "Weak User",
        email: "weak@example.test",
        password: "short",
        role: "VIEWER",
      }).success,
    ).toBe(false);
  });

  it("requires actual user changes and rejects password reuse", () => {
    expect(adminUserUpdateSchema.safeParse({}).success).toBe(false);
    expect(adminUserUpdateSchema.safeParse({ disabled: true }).success).toBe(
      true,
    );
    expect(
      changePasswordSchema.safeParse({
        currentPassword: "a-long-example-password",
        newPassword: "a-long-example-password",
      }).success,
    ).toBe(false);
  });
});
