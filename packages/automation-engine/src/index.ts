import type { WorkflowNode } from "../../contracts/src/index.js";

export type WorkflowRuntime = {
  navigate(url: string): Promise<void>;
  click(selector: string): Promise<void>;
  fill(selector: string, value: string): Promise<void>;
  wait(milliseconds: number): Promise<void>;
  assertText(text: string): Promise<void>;
  screenshot(): Promise<string | null>;
  extractText(selector: string | undefined): Promise<string>;
};

export type WorkflowResult = {
  actionCount: number;
  screenshots: string[];
  extracted: Record<string, string>;
};

export async function executeWorkflow(
  nodes: WorkflowNode[],
  runtime: WorkflowRuntime,
  maxActions: number,
  signal?: AbortSignal,
): Promise<WorkflowResult> {
  const result: WorkflowResult = {
    actionCount: 0,
    screenshots: [],
    extracted: {},
  };
  for (const node of nodes) {
    if (signal?.aborted) throw new Error("Execution was cancelled.");
    if (result.actionCount >= maxActions)
      throw new Error("Workflow action limit was reached.");
    switch (node.type) {
      case "navigate":
        await runtime.navigate(node.url);
        break;
      case "click":
        await runtime.click(node.selector);
        break;
      case "fill":
        await runtime.fill(node.selector, node.value);
        break;
      case "wait":
        await runtime.wait(node.milliseconds);
        break;
      case "assertText":
        await runtime.assertText(node.text);
        break;
      case "screenshot": {
        const path = await runtime.screenshot();
        if (path) result.screenshots.push(path);
        break;
      }
      case "extractText":
        result.extracted[node.key] = await runtime.extractText(node.selector);
        break;
      default: {
        const unreachable: never = node;
        throw new Error(
          `Unsupported workflow node: ${JSON.stringify(unreachable)}`,
        );
      }
    }
    result.actionCount += 1;
  }
  return result;
}
