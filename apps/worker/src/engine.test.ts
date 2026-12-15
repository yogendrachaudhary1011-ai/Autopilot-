import { describe, expect, it } from "vitest";
import {
  executeWorkflow,
  type WorkflowRuntime,
} from "../../../packages/automation-engine/src/index.js";
import type { WorkflowNode } from "../../../packages/contracts/src/index.js";

function createRuntime(events: string[]): WorkflowRuntime {
  return {
    navigate: async (url) => {
      events.push(`navigate:${url}`);
    },
    click: async (selector) => {
      events.push(`click:${selector}`);
    },
    fill: async (selector, value) => {
      events.push(`fill:${selector}:${value}`);
    },
    wait: async (milliseconds) => {
      events.push(`wait:${milliseconds}`);
    },
    assertText: async (text) => {
      events.push(`assert:${text}`);
    },
    screenshot: async () => {
      events.push("screenshot");
      return "artifact-1";
    },
    extractText: async (selector) => {
      events.push(`extract:${selector ?? "body"}`);
      return "fixture text";
    },
  };
}

describe("bounded workflow interpreter", () => {
  it("runs supported steps in order and returns extracted evidence", async () => {
    const events: string[] = [];
    const nodes: WorkflowNode[] = [
      { id: "go", type: "navigate", url: "https://example.test" },
      { id: "check", type: "assertText", text: "ready" },
      { id: "capture", type: "screenshot" },
      { id: "extract", type: "extractText", key: "summary" },
    ];
    const result = await executeWorkflow(nodes, createRuntime(events), 4);
    expect(events).toEqual([
      "navigate:https://example.test",
      "assert:ready",
      "screenshot",
      "extract:body",
    ]);
    expect(result).toEqual({
      actionCount: 4,
      screenshots: ["artifact-1"],
      extracted: { summary: "fixture text" },
    });
  });

  it("stops before exceeding its configured action limit", async () => {
    const events: string[] = [];
    const nodes: WorkflowNode[] = [
      { id: "one", type: "wait", milliseconds: 0 },
      { id: "two", type: "wait", milliseconds: 0 },
    ];
    await expect(
      executeWorkflow(nodes, createRuntime(events), 1),
    ).rejects.toThrow("action limit");
    expect(events).toEqual(["wait:0"]);
  });
});
