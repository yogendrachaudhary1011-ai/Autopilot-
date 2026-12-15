import "./env.js";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";
import {
  automationJobSchema,
  nextScheduledAt,
  scheduledAutomationJobSchema,
  workflowNodeSchema,
  type AutomationJob,
  type AutomationQueueJob,
  type WorkflowNode,
} from "../../../packages/contracts/src/index.js";
import { executeWorkflow } from "../../../packages/automation-engine/src/index.js";
import { pool, prisma } from "../../../packages/database/src/index.js";
import {
  assertWorkflowEncryptionConfigured,
  chromiumResolverRules,
  decryptWorkflowValues,
  hostIsApproved,
  isDevelopmentLocalFixture,
  validateTargetUrl,
  validateWebSocketTarget,
} from "../../../packages/security/src/index.js";

const queueName = "autopilot-executions";
const artifactsRoot = resolve(process.env.ARTIFACTS_DIR ?? "./artifacts");
const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
  maxRetriesPerRequest: null,
});
const publisher = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
  maxRetriesPerRequest: null,
});
const workerId = `${process.pid}-${randomUUID()}`;
const terminalStates = new Set([
  "COMPLETED",
  "FAILED",
  "CANCELLED",
  "TIMED_OUT",
]);
const activeStates = [
  "STARTING",
  "RUNNING",
  "PAUSING",
  "PAUSED",
  "RESUMING",
] as const;

type AutomationRecord = NonNullable<
  Awaited<ReturnType<typeof prisma.automation.findFirst>>
>;
type ExecutionRecord = NonNullable<
  Awaited<ReturnType<typeof prisma.execution.findUnique>>
>;
type ModeResult = {
  title?: string;
  pagesVisited?: string[];
  text?: string;
  extracted?: Record<string, string>;
  [key: string]: unknown;
};
type ActionRecorder = (url?: string) => Promise<void>;

class ExecutionTimeoutError extends Error {
  constructor() {
    super("Execution reached its configured deadline.");
    this.name = "ExecutionTimeoutError";
  }
}

async function publishEvent(
  workspaceId: string,
  executionId: string,
  event: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await publisher.publish(
    "autopilot:events",
    JSON.stringify({ workspaceId, executionId, event, payload }),
  );
}

async function setStatus(
  execution: ExecutionRecord,
  owner: string,
  status:
    | "STARTING"
    | "RUNNING"
    | "PAUSED"
    | "COMPLETED"
    | "FAILED"
    | "CANCELLED"
    | "TIMED_OUT",
): Promise<void> {
  const now = new Date();
  const data = {
    status,
    ...(status === "RUNNING" && !execution.startedAt ? { startedAt: now } : {}),
    ...(terminalStates.has(status)
      ? { completedAt: now, leaseOwner: null, leaseExpiresAt: null }
      : { heartbeatAt: now, leaseExpiresAt: new Date(now.getTime() + 30_000) }),
  };
  const changed = await prisma.execution.updateMany({
    where: {
      id: execution.id,
      leaseOwner: owner,
      status: { in: [...activeStates] },
    },
    data,
  });
  if (changed.count)
    await publishEvent(
      execution.workspaceId,
      execution.id,
      "execution:update",
      { status },
    );
}

async function checkpoint(
  execution: ExecutionRecord,
  owner: string,
  deadline: number,
): Promise<"continue" | "cancel"> {
  if (Date.now() >= deadline) throw new ExecutionTimeoutError();
  while (true) {
    const current = await prisma.execution.findUnique({
      where: { id: execution.id },
      select: { status: true, leaseOwner: true },
    });
    if (
      !current ||
      current.leaseOwner !== owner ||
      current.status === "CANCELLED" ||
      current.status === "FAILED" ||
      current.status === "TIMED_OUT"
    )
      return "cancel";
    if (current.status === "PAUSING") {
      const changed = await prisma.execution.updateMany({
        where: { id: execution.id, leaseOwner: owner, status: "PAUSING" },
        data: {
          status: "PAUSED",
          heartbeatAt: new Date(),
          leaseExpiresAt: new Date(Date.now() + 30_000),
        },
      });
      if (changed.count)
        await publishEvent(
          execution.workspaceId,
          execution.id,
          "execution:update",
          { status: "PAUSED" },
        );
    }
    if (current.status === "RESUMING")
      await setStatus(execution, owner, "RUNNING");
    if (current.status === "PAUSED" || current.status === "PAUSING") {
      await delay(500);
      if (Date.now() >= deadline) throw new ExecutionTimeoutError();
      continue;
    }
    return "continue";
  }
}

async function recordAction(
  execution: ExecutionRecord,
  owner: string,
  maxActions: number,
  url?: string,
): Promise<number> {
  const changed = await prisma.execution.updateMany({
    where: {
      id: execution.id,
      workspaceId: execution.workspaceId,
      leaseOwner: owner,
      status: { in: ["RUNNING", "RESUMING", "PAUSING"] },
      actionCount: { lt: maxActions },
    },
    data: {
      actionCount: { increment: 1 },
      ...(url ? { currentUrl: url } : {}),
      heartbeatAt: new Date(),
      leaseExpiresAt: new Date(Date.now() + 30_000),
    },
  });
  if (!changed.count)
    throw new Error("Execution was cancelled or reached its action limit.");
  const current = await prisma.execution.findUniqueOrThrow({
    where: { id: execution.id },
    select: { actionCount: true },
  });
  await publishEvent(
    execution.workspaceId,
    execution.id,
    "execution:progress",
    { actionCount: current.actionCount, ...(url ? { url } : {}) },
  );
  return current.actionCount;
}

async function captureScreenshot(
  execution: ExecutionRecord,
  page: Page,
): Promise<string> {
  const directory = resolve(artifactsRoot, execution.id);
  const rel = relative(artifactsRoot, directory);
  if (!rel || rel.startsWith(`..${sep}`) || rel === "..")
    throw new Error("Artifact path escaped the configured artifact directory.");
  await mkdir(directory, { recursive: true });
  const fileName = `screen-${Date.now()}-${randomUUID().slice(0, 8)}.png`;
  const absolute = resolve(directory, fileName);
  const bytes = await page.screenshot({
    type: "png",
    fullPage: false,
    animations: "disabled",
    timeout: 10_000,
  });
  await writeFile(absolute, bytes, { flag: "wx" });
  const relativePath = `${execution.id}/${fileName}`;
  let artifactId: string | null = null;
  try {
    const artifact = await prisma.artifact.create({
      data: {
        executionId: execution.id,
        kind: "SCREENSHOT",
        path: relativePath,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        sizeBytes: bytes.byteLength,
      },
    });
    artifactId = artifact.id;
    await publishEvent(
      execution.workspaceId,
      execution.id,
      "execution:preview",
      { artifactId: artifact.id, url: page.url() },
    );
    return artifact.id;
  } catch (error) {
    if (artifactId)
      await prisma.artifact
        .deleteMany({ where: { id: artifactId } })
        .catch(() => undefined);
    await rm(absolute, { force: true });
    throw error;
  }
}

async function routePolicy(
  context: BrowserContext,
  approvedHosts: string[],
): Promise<void> {
  await context.routeWebSocket(/.*/, async (webSocket) => {
    try {
      await validateWebSocketTarget(webSocket.url(), approvedHosts);
      webSocket.connectToServer();
    } catch {
      await webSocket
        .close({
          code: 1008,
          reason: "Blocked by the automation network policy.",
        })
        .catch(() => undefined);
    }
  });
  await context.route("**/*", async (route) => {
    const requestUrl = route.request().url();
    try {
      const url = new URL(requestUrl);
      if (!hostIsApproved(url.hostname, approvedHosts))
        throw new Error("Host is outside the allowlist.");
      const local = isDevelopmentLocalFixture(url);
      await validateTargetUrl(requestUrl, approvedHosts, local);
      await route.continue();
    } catch {
      await route.abort("blockedbyclient").catch(() => undefined);
    }
  });
}

async function navigate(
  page: Page,
  execution: ExecutionRecord,
  automation: AutomationRecord,
  owner: string,
  deadline: number,
  url: string,
  record: ActionRecorder,
): Promise<void> {
  if (
    !automation.approvedHosts.some((host) =>
      hostIsApproved(new URL(url).hostname, [host]),
    )
  )
    throw new Error("Navigation URL host is not approved.");
  if ((await checkpoint(execution, owner, deadline)) === "cancel")
    throw new Error("Execution was cancelled.");
  await validateTargetUrl(
    url,
    automation.approvedHosts,
    isDevelopmentLocalFixture(new URL(url)),
  );
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await record(page.url());
}

function redactError(error: unknown, targetUrl: string): string {
  const raw = error instanceof Error ? error.message : "Browser task failed.";
  const base = new URL(targetUrl);
  return raw
    .replaceAll(targetUrl, `${base.origin}${base.pathname}`)
    .replace(/https?:\/\/[^\s"']+/g, (candidate) => {
      try {
        const url = new URL(candidate);
        return `${url.origin}${url.pathname}`;
      } catch {
        return "[url]";
      }
    })
    .slice(0, 500);
}

async function waitWithControl(
  execution: ExecutionRecord,
  owner: string,
  deadline: number,
  milliseconds: number,
): Promise<void> {
  const end = Math.min(deadline, Date.now() + milliseconds);
  while (Date.now() < end) {
    if ((await checkpoint(execution, owner, deadline)) === "cancel")
      throw new Error("Execution was cancelled.");
    await delay(Math.min(500, end - Date.now()));
  }
}

async function runMode(context: {
  execution: ExecutionRecord;
  automation: AutomationRecord;
  owner: string;
  deadline: number;
  page: Page;
  record: ActionRecorder;
}): Promise<ModeResult> {
  const { execution, automation, owner, deadline, page, record } = context;
  const actionLimit = automation.maxActions;
  const pagesVisited: string[] = [];
  const workflowParse = workflowNodeSchema
    .array()
    .max(100)
    .safeParse(decryptWorkflowValues(automation.workflow));
  const workflow: WorkflowNode[] = workflowParse.success
    ? workflowParse.data
    : [];
  const screenshotsSuppressed = workflow.some((node) => node.type === "fill");
  if (
    (automation.mode === "WORKFLOW" || automation.mode === "CUSTOM_LOGIC") &&
    !workflowParse.success
  )
    throw new Error("Stored workflow definition is invalid.");

  const start = async () =>
    navigate(
      page,
      execution,
      automation,
      owner,
      deadline,
      automation.targetUrl,
      record,
    );
  switch (automation.mode) {
    case "SCROLL_REFRESH": {
      await start();
      const iterations = Math.max(
        0,
        Math.floor((actionLimit - execution.actionCount) / 2),
      );
      for (let index = 0; index < iterations; index += 1) {
        if ((await checkpoint(execution, owner, deadline)) === "cancel")
          throw new Error("Execution was cancelled.");
        await page.evaluate(() =>
          window.scrollBy({
            top: Math.max(window.innerHeight * 0.75, 400),
            behavior: "auto",
          }),
        );
        await record(page.url());
        if (!screenshotsSuppressed && (index === 0 || (index + 1) % 5 === 0))
          await captureScreenshot(execution, page);
        if (index < iterations - 1) {
          await waitWithControl(
            execution,
            owner,
            deadline,
            automation.intervalSeconds * 1000,
          );
          await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 });
          await record(page.url());
        }
      }
      return {
        title: await page.title(),
        pagesVisited: [page.url()],
        iterations,
      };
    }
    case "DEEP_READER": {
      await start();
      const chunks: string[] = [];
      let atBottom = false;
      for (
        let index = 0;
        index < actionLimit - execution.actionCount;
        index += 1
      ) {
        if ((await checkpoint(execution, owner, deadline)) === "cancel")
          throw new Error("Execution was cancelled.");
        const part = await page
          .locator("body")
          .innerText({ timeout: 10_000 })
          .catch(() => "");
        if (part && (chunks.length === 0 || chunks[chunks.length - 1] !== part))
          chunks.push(part.slice(0, 20_000));
        const state = await page.evaluate(() => ({
          y: window.scrollY,
          height: document.documentElement.scrollHeight,
          viewport: window.innerHeight,
        }));
        if (state.y + state.viewport >= state.height - 4) {
          if (atBottom) break;
          atBottom = true;
        } else {
          atBottom = false;
        }
        await page.evaluate(() =>
          window.scrollBy({
            top: Math.max(window.innerHeight * 0.85, 500),
            behavior: "auto",
          }),
        );
        await record(page.url());
        if (!screenshotsSuppressed && (index === 0 || (index + 1) % 5 === 0))
          await captureScreenshot(execution, page);
      }
      return {
        title: await page.title(),
        pagesVisited: [page.url()],
        text: chunks.join("\n\n").slice(0, 100_000),
      };
    }
    case "TAB_SWITCHING": {
      const urls = [automation.targetUrl, ...automation.additionalUrls].slice(
        0,
        Math.min(10, actionLimit - execution.actionCount),
      );
      const titles: string[] = [];
      for (let index = 0; index < urls.length; index += 1) {
        const tab = index === 0 ? page : await page.context().newPage();
        await navigate(
          tab,
          execution,
          automation,
          owner,
          deadline,
          urls[index]!,
          record,
        );
        const title = await tab.title();
        titles.push(title);
        pagesVisited.push(tab.url());
        if (!screenshotsSuppressed) await captureScreenshot(execution, tab);
        if (index < urls.length - 1)
          await waitWithControl(
            execution,
            owner,
            deadline,
            Math.min(automation.intervalSeconds * 1000, 5000),
          );
      }
      return { pagesVisited, titles, openTabs: Math.min(urls.length, 10) };
    }
    case "SMART_BROWSE": {
      const origin = new URL(automation.targetUrl).origin;
      const queue: Array<{ url: string; depth: number }> = [
        { url: automation.targetUrl, depth: 0 },
      ];
      const visited = new Set<string>();
      while (queue.length && visited.size < actionLimit) {
        if ((await checkpoint(execution, owner, deadline)) === "cancel")
          throw new Error("Execution was cancelled.");
        const next = queue.shift()!;
        if (visited.has(next.url) || new URL(next.url).origin !== origin)
          continue;
        visited.add(next.url);
        await navigate(
          page,
          execution,
          automation,
          owner,
          deadline,
          next.url,
          record,
        );
        pagesVisited.push(page.url());
        if (
          !screenshotsSuppressed &&
          (visited.size === 1 || visited.size % 5 === 0)
        )
          await captureScreenshot(execution, page);
        if (next.depth < 2) {
          const hrefs = await page
            .locator("a[href]")
            .evaluateAll((elements) =>
              elements
                .map((element) => (element as HTMLAnchorElement).href)
                .slice(0, 200),
            );
          for (const href of hrefs) {
            try {
              const candidate = new URL(href);
              candidate.hash = "";
              if (
                candidate.origin === origin &&
                hostIsApproved(candidate.hostname, automation.approvedHosts) &&
                !visited.has(candidate.toString()) &&
                !queue.some((item) => item.url === candidate.toString())
              ) {
                queue.push({
                  url: candidate.toString(),
                  depth: next.depth + 1,
                });
              }
            } catch {
              // Invalid links are omitted from the bounded crawl.
            }
          }
        }
      }
      return { pagesVisited };
    }
    case "WORKFLOW":
    case "CUSTOM_LOGIC": {
      await start();
      const extracted: Record<string, string> = {};
      const workflowResult = await executeWorkflow(
        workflow,
        {
          navigate: (url) =>
            navigate(page, execution, automation, owner, deadline, url, record),
          click: async (selector) => {
            if ((await checkpoint(execution, owner, deadline)) === "cancel")
              throw new Error("Execution was cancelled.");
            await page.locator(selector).first().click({ timeout: 10_000 });
            await record(page.url());
          },
          fill: async (selector, value) => {
            if ((await checkpoint(execution, owner, deadline)) === "cancel")
              throw new Error("Execution was cancelled.");
            await page
              .locator(selector)
              .first()
              .fill(value, { timeout: 10_000 });
            await record(page.url());
          },
          wait: async (milliseconds) => {
            await waitWithControl(execution, owner, deadline, milliseconds);
            await record(page.url());
          },
          assertText: async (text) => {
            if ((await checkpoint(execution, owner, deadline)) === "cancel")
              throw new Error("Execution was cancelled.");
            await page
              .getByText(text, { exact: false })
              .first()
              .waitFor({ state: "visible", timeout: 10_000 });
            await record(page.url());
          },
          screenshot: async () => {
            if ((await checkpoint(execution, owner, deadline)) === "cancel")
              throw new Error("Execution was cancelled.");
            const artifact = screenshotsSuppressed
              ? null
              : await captureScreenshot(execution, page);
            await record(page.url());
            return artifact;
          },
          extractText: async (selector) => {
            if ((await checkpoint(execution, owner, deadline)) === "cancel")
              throw new Error("Execution was cancelled.");
            const text = await (
              selector
                ? page.locator(selector).first().innerText()
                : page.locator("body").innerText()
            ).catch(() => "");
            const value = text.slice(0, 20_000);
            await record(page.url());
            return value;
          },
        },
        Math.max(0, actionLimit - execution.actionCount - 1),
        undefined,
      );
      Object.assign(extracted, workflowResult.extracted);
      pagesVisited.push(page.url());
      return {
        title: await page.title(),
        pagesVisited,
        extracted,
        workflowActionCount: workflowResult.actionCount,
      };
    }
    default: {
      const neverMode: never = automation.mode;
      throw new Error(`Unsupported automation mode: ${neverMode}`);
    }
  }
}

async function markExpiredLeases(): Promise<void> {
  const now = new Date();
  const stale = await prisma.execution.findMany({
    where: {
      status: { in: [...activeStates] },
      OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }],
    },
    select: { id: true, workspaceId: true },
  });
  for (const execution of stale) {
    const changed = await prisma.execution.updateMany({
      where: {
        id: execution.id,
        status: { in: [...activeStates] },
        OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: new Date() } }],
      },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        leaseOwner: null,
        leaseExpiresAt: null,
        errorCode: "WORKER_LOST",
        errorMessage:
          "The browser worker stopped responding. The run was stopped to avoid replaying browser actions.",
      },
    });
    if (changed.count)
      await publishEvent(
        execution.workspaceId,
        execution.id,
        "execution:update",
        { status: "FAILED", errorCode: "WORKER_LOST" },
      );
  }
}

async function runExecution(data: AutomationJob): Promise<void> {
  const execution = await prisma.execution.findFirst({
    where: { id: data.executionId, workspaceId: data.workspaceId },
  });
  if (!execution || execution.status !== "QUEUED") return;
  const automation = await prisma.automation.findFirst({
    where: {
      id: data.automationId,
      workspaceId: data.workspaceId,
      archivedAt: null,
    },
  });
  if (!automation || !automation.enabled) {
    await prisma.execution.updateMany({
      where: { id: data.executionId, status: "QUEUED" },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        errorCode: "AUTOMATION_UNAVAILABLE",
        errorMessage:
          "The automation was removed or disabled before the worker started.",
      },
    });
    return;
  }
  const owner = `${workerId}:${randomUUID()}`;
  const now = new Date();
  const lease = await prisma.execution.updateMany({
    where: {
      id: data.executionId,
      workspaceId: data.workspaceId,
      status: "QUEUED",
    },
    data: {
      status: "STARTING",
      leaseOwner: owner,
      leaseExpiresAt: new Date(now.getTime() + 30_000),
      heartbeatAt: now,
      startedAt: now,
    },
  });
  if (!lease.count) return;
  const ownedExecution = await prisma.execution.findUniqueOrThrow({
    where: { id: data.executionId },
  });
  const configuredMax = Number(process.env.MAX_EXECUTION_SECONDS ?? 900);
  const maxDuration = Math.min(
    3600,
    Math.max(10, Number.isFinite(configuredMax) ? configuredMax : 900),
    Math.max(10, automation.maxDurationSeconds),
  );
  const deadline = Date.now() + maxDuration * 1000;
  let browser: Browser | null = null;
  let actionCount = 0;
  const leaseTimer = setInterval(() => {
    void prisma.execution
      .updateMany({
        where: {
          id: data.executionId,
          leaseOwner: owner,
          status: { in: [...activeStates] },
        },
        data: {
          heartbeatAt: new Date(),
          leaseExpiresAt: new Date(Date.now() + 30_000),
        },
      })
      .catch(() => undefined);
  }, 5_000);
  leaseTimer.unref();
  try {
    await publishEvent(data.workspaceId, data.executionId, "execution:update", {
      status: "STARTING",
    });
    const hosts = automation.approvedHosts;
    const target = new URL(automation.targetUrl);
    const allowLocal = isDevelopmentLocalFixture(target);
    await validateTargetUrl(automation.targetUrl, hosts, allowLocal);
    if (automation.browser !== "CHROMIUM")
      throw new Error(
        "Firefox and WebKit runs are disabled until the deployment supplies a network egress policy for those engines.",
      );
    const resolverRules = await chromiumResolverRules(hosts);
    browser = await chromium.launch({
      headless: true,
      args: [
        `--host-resolver-rules=${resolverRules}`,
        "--disable-background-networking",
        "--disable-component-update",
        "--no-first-run",
      ],
    });
    const viewportValue = automation.viewport;
    const viewport =
      viewportValue &&
      typeof viewportValue === "object" &&
      "width" in viewportValue &&
      "height" in viewportValue
        ? {
            width: Number(viewportValue.width),
            height: Number(viewportValue.height),
          }
        : { width: 1365, height: 900 };
    if (
      !Number.isInteger(viewport.width) ||
      !Number.isInteger(viewport.height) ||
      viewport.width < 320 ||
      viewport.width > 3840 ||
      viewport.height < 240 ||
      viewport.height > 2160
    )
      throw new Error("Stored browser viewport is invalid.");
    const browserContext = await browser.newContext({
      viewport,
      acceptDownloads: false,
      serviceWorkers: "block",
    });
    await routePolicy(browserContext, hosts);
    const page = await browserContext.newPage();
    page.setDefaultTimeout(10_000);
    page.setDefaultNavigationTimeout(30_000);
    page.on("download", (download) => {
      void download.cancel();
    });
    const changed = await prisma.execution.updateMany({
      where: { id: data.executionId, leaseOwner: owner, status: "STARTING" },
      data: {
        status: "RUNNING",
        heartbeatAt: new Date(),
        leaseExpiresAt: new Date(Date.now() + 30_000),
      },
    });
    if (!changed.count) return;
    await publishEvent(data.workspaceId, data.executionId, "execution:update", {
      status: "RUNNING",
    });
    const record: ActionRecorder = async (url) => {
      if ((await checkpoint(ownedExecution, owner, deadline)) === "cancel")
        throw new Error("Execution was cancelled.");
      actionCount = await recordAction(
        ownedExecution,
        owner,
        automation.maxActions,
        url,
      );
    };
    const result = await runMode({
      execution: ownedExecution,
      automation,
      owner,
      deadline,
      page,
      record,
    });
    if ((await checkpoint(ownedExecution, owner, deadline)) === "cancel")
      return;
    const hasFillSteps =
      Array.isArray(automation.workflow) &&
      automation.workflow.some((node) =>
        Boolean(
          node &&
            typeof node === "object" &&
            !Array.isArray(node) &&
            "type" in node &&
            node.type === "fill",
        ),
      );
    if (!hasFillSteps) await captureScreenshot(ownedExecution, page);
    if ((await checkpoint(ownedExecution, owner, deadline)) === "cancel")
      return;
    const completed = await prisma.execution.updateMany({
      where: {
        id: data.executionId,
        leaseOwner: owner,
        status: { in: ["RUNNING", "RESUMING", "PAUSING"] },
      },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        result: { ...result, actionCount },
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    if (completed.count)
      await publishEvent(
        data.workspaceId,
        data.executionId,
        "execution:update",
        { status: "COMPLETED", actionCount },
      );
  } catch (error) {
    const message = redactError(error, automation.targetUrl);
    const timedOut = error instanceof ExecutionTimeoutError;
    const changed = await prisma.execution.updateMany({
      where: {
        id: data.executionId,
        leaseOwner: owner,
        status: { in: [...activeStates] },
      },
      data: {
        status: timedOut ? "TIMED_OUT" : "FAILED",
        completedAt: new Date(),
        errorCode: timedOut ? "EXECUTION_TIMEOUT" : "BROWSER_EXECUTION_FAILED",
        errorMessage: message,
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    if (changed.count)
      await publishEvent(
        data.workspaceId,
        data.executionId,
        "execution:update",
        { status: timedOut ? "TIMED_OUT" : "FAILED", errorMessage: message },
      );
    throw error;
  } finally {
    clearInterval(leaseTimer);
    if (browser) await browser.close().catch(() => undefined);
  }
}

async function runJob(job: Job<AutomationQueueJob>): Promise<void> {
  if (job.name === "scheduled-run") {
    const parsed = scheduledAutomationJobSchema.safeParse(job.data);
    if (!parsed.success)
      throw new Error(
        "Queue payload did not match the scheduled automation contract.",
      );
    const scheduled = await prisma.schedule.findFirst({
      where: {
        id: parsed.data.scheduleId,
        workspaceId: parsed.data.workspaceId,
        automationId: parsed.data.automationId,
        enabled: true,
        automation: { enabled: true, archivedAt: null },
      },
      include: { automation: true },
    });
    if (!scheduled || !job.id) return;
    const runKey = createHash("sha256")
      .update(`${scheduled.id}:${job.id}`)
      .digest("hex");
    const execution = await prisma.$transaction(async (tx) => {
      const existing = await tx.execution.findFirst({
        where: { workspaceId: scheduled.workspaceId, jobId: runKey },
      });
      if (existing) return existing;
      const created = await tx.execution.create({
        data: {
          jobId: runKey,
          workspaceId: scheduled.workspaceId,
          automationId: scheduled.automationId,
          status: "QUEUED",
          mode: scheduled.automation.mode,
          browser: scheduled.automation.browser,
          targetUrl: scheduled.automation.targetUrl,
        },
      });
      await tx.schedule.updateMany({
        where: {
          id: scheduled.id,
          workspaceId: scheduled.workspaceId,
          enabled: true,
        },
        data: {
          lastRunAt: new Date(),
          nextRunAt: nextScheduledAt(scheduled.cron, scheduled.timezone),
        },
      });
      await tx.auditLog.create({
        data: {
          workspaceId: scheduled.workspaceId,
          action: "schedule.execution_requested",
          subjectType: "execution",
          subjectId: created.id,
          metadata: { scheduleId: scheduled.id },
        },
      });
      return created;
    });
    await runExecution({
      executionId: execution.id,
      automationId: scheduled.automationId,
      workspaceId: scheduled.workspaceId,
    });
    return;
  }
  const parsed = automationJobSchema.safeParse(job.data);
  if (!parsed.success)
    throw new Error("Queue payload did not match the automation job contract.");
  await runExecution(parsed.data);
}

async function bootstrap(): Promise<void> {
  assertWorkflowEncryptionConfigured();
  await prisma.$queryRaw`SELECT 1`;
  await redis.ping();
  await markExpiredLeases();
  const heartbeat = async () => {
    await publisher.set(
      "autopilot:worker:heartbeat",
      new Date().toISOString(),
      "EX",
      20,
    );
  };
  await heartbeat();
  const heartbeatTimer = setInterval(() => {
    void heartbeat().catch(() => undefined);
    void markExpiredLeases().catch(() => undefined);
  }, 5_000);
  heartbeatTimer.unref();
  const concurrency = Math.min(
    8,
    Math.max(1, Number(process.env.MAX_CONCURRENT_BROWSERS ?? 2)),
  );
  const worker = new Worker<AutomationQueueJob>(queueName, runJob, {
    connection: redis,
    concurrency: Number.isFinite(concurrency) ? concurrency : 2,
    lockDuration: 30_000,
    stalledInterval: 30_000,
    maxStalledCount: 0,
  });
  worker.on("failed", (job, error) => {
    if (job)
      process.stderr.write(
        `Execution job ${job.id ?? "unknown"} failed: ${redactError(error, "http://worker.invalid/")}\n`,
      );
  });
  worker.on("error", () =>
    process.stderr.write("Worker queue connection reported an error.\n"),
  );
  const fixtureUrl = new URL("http://localhost:3002/demo-fixture");
  const fixtureServer: Server | null = isDevelopmentLocalFixture(fixtureUrl)
    ? createServer((request, response) => {
        const requestUrl = new URL(request.url ?? "/", "http://localhost");
        if (
          request.method !== "GET" ||
          requestUrl.pathname !== "/demo-fixture"
        ) {
          response
            .writeHead(404, { "content-type": "text/plain; charset=utf-8" })
            .end("Not found");
          return;
        }
        const page = Number(requestUrl.searchParams.get("page") ?? "1");
        response.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        });
        response.end(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AutoPilot local fixture · Page ${page}</title><style>body{font:16px/1.6 system-ui;margin:0;background:#f4f6fb;color:#192235}header,main{max-width:820px;margin:auto;padding:28px}header{background:#172238;color:white}article,form{background:white;border:1px solid #dce2ed;border-radius:14px;padding:20px;margin:16px 0}a{color:#4f46e5}button{padding:8px 12px}section{min-height:260px;padding-top:32px}</style></head><body><header><small>LOCAL TEST SITE · NO EXTERNAL REQUESTS</small><h1>AutoPilot fixture page ${page}</h1><p>Use this page to verify navigation, text checks, scrolling, and screenshots.</p></header><main><article><h2>Page is ready</h2><p data-testid="fixture-status">The local fixture loaded successfully.</p><p>Page number: <strong>${page}</strong></p><a href="/demo-fixture?page=${page + 1}">Open the next fixture page</a></article><form><label for="note">Test text input</label><br><input id="note" name="note" autocomplete="off"><button type="button" id="submit-note">Save locally</button><p id="saved-note" aria-live="polite">Nothing saved yet.</p></form><section><h2>Long page section</h2><p>This deterministic fixture has no third-party assets and makes no outbound network requests.</p></section><section><h2>End of content</h2><p>Scroll completion marker.</p></section></main><script>document.querySelector('#submit-note').addEventListener('click',()=>{document.querySelector('#saved-note').textContent='Saved: '+document.querySelector('#note').value})</script></body></html>`,
        );
      }).listen(3002, "0.0.0.0")
    : null;
  const shutdown = async () => {
    clearInterval(heartbeatTimer);
    await worker.close();
    if (fixtureServer)
      await new Promise<void>((resolveClose) =>
        fixtureServer.close(() => resolveClose()),
      );
    await Promise.all([
      redis.quit(),
      publisher.quit(),
      prisma.$disconnect(),
      pool.end(),
    ]);
  };
  process.once("SIGTERM", () => void shutdown());
  process.once("SIGINT", () => void shutdown());
}

bootstrap().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack : String(error)}\n`,
  );
  process.exitCode = 1;
});
