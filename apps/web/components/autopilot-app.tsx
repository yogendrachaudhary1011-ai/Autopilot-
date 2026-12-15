"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { io, type Socket } from "socket.io-client";
import Image from "next/image";
import { useForm } from "react-hook-form";
import { create } from "zustand";
import {
  Activity,
  Archive,
  ArrowDown,
  ArrowUpRight,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  Cpu,
  ExternalLink,
  FileClock,
  Globe2,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Pause,
  Play,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Square,
  Workflow,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { WorkflowStudio } from "./workflow-studio";

type User = {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "OPERATOR" | "VIEWER";
  workspaceId: string;
};
type TeamUser = {
  id: string;
  name: string;
  email: string;
  role: User["role"];
  disabledAt: string | null;
  createdAt: string;
};
type Automation = {
  id: string;
  name: string;
  description: string;
  targetUrl: string;
  approvedHosts: string[];
  additionalUrls: string[];
  workflowId: string | null;
  mode: string;
  browser: string;
  enabled: boolean;
  maxDurationSeconds: number;
  maxActions: number;
  intervalSeconds: number;
  viewport: { width: number; height: number };
  workflow: unknown[];
  createdAt: string;
  updatedAt: string;
  _count?: { executions: number };
};
type Artifact = {
  id: string;
  kind: string;
  sizeBytes: number;
  createdAt: string;
};
type Execution = {
  id: string;
  status: string;
  mode: string;
  browser: string;
  targetUrl: string;
  currentUrl: string | null;
  actionCount: number;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  result: Record<string, unknown> | null;
  artifacts: Artifact[];
  automation: { id: string; name: string } | null;
};
type WorkflowRecord = {
  id: string;
  name: string;
  description: string;
  version: number;
  nodes: unknown[];
  updatedAt: string;
};
type ScheduleRecord = {
  id: string;
  automationId: string;
  cron: string;
  timezone: string;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  automation: { id: string; name: string; enabled: boolean };
};
type Metrics = {
  activeSessions: number;
  queuedTasks: number;
  runningBrowserInstances: number;
  completedExecutions: number;
  failedExecutions: number;
  successRate: number | null;
  averageExecutionDurationMs: number | null;
  processCpuPercent: number;
  memoryBytes: number;
  memoryPercentOfHost: number;
  workerAvailable: boolean;
  queue: Record<string, number>;
  upcomingSchedules: Array<{
    id: string;
    nextRunAt: string | null;
    automation: { name: string };
  }>;
  recentActivity: Array<{
    id: string;
    status: string;
    mode: string;
    createdAt: string;
    automation: { name: string } | null;
  }>;
  recentFailures: Array<{
    id: string;
    errorCode: string | null;
    errorMessage: string | null;
    createdAt: string;
    automation: { name: string } | null;
  }>;
};
type Screen =
  | "overview"
  | "automations"
  | "schedules"
  | "workflows"
  | "history"
  | "browser"
  | "users"
  | "settings";
type UiState = { screen: Screen; setScreen: (screen: Screen) => void };
const useUi = create<UiState>((set) => ({
  screen: "overview",
  setScreen: (screen) => set({ screen }),
}));

const api = async <T,>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    let detail = `Request failed (${response.status}).`;
    try {
      const data = (await response.json()) as {
        error?: unknown;
        message?: unknown;
      };
      const value = data.error ?? data.message;
      if (typeof value === "string") detail = value;
      else if (
        value &&
        typeof value === "object" &&
        "message" in value &&
        typeof value.message === "string"
      )
        detail = value.message;
    } catch {
      /* Keep the status-only message when the response is not JSON. */
    }
    throw new Error(detail);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
};

const post = <T,>(path: string, value?: unknown) =>
  api<T>(path, {
    method: "POST",
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  });
const friendlyDate = (value: string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";
const duration = (milliseconds: number | null) =>
  milliseconds === null
    ? "—"
    : milliseconds < 1000
      ? `${milliseconds} ms`
      : `${(milliseconds / 1000).toFixed(1)} sec`;
const modeLabel = (mode: string) =>
  ({
    SCROLL_REFRESH: "Scroll & refresh",
    DEEP_READER: "Deep reader",
    TAB_SWITCHING: "Tab switching",
    SMART_BROWSE: "Smart browse",
    WORKFLOW: "Workflow",
    CUSTOM_LOGIC: "Custom logic",
  })[mode] ?? mode;
const statusClass = (status: string) =>
  ["COMPLETED"].includes(status)
    ? "success"
    : ["FAILED", "TIMED_OUT"].includes(status)
      ? "failed"
      : ["QUEUED", "PAUSED", "PAUSING", "RESUMING"].includes(status)
        ? "warning"
        : "running";
const statusLabel = (status: string) =>
  status.toLowerCase().replaceAll("_", " ");

function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <div className={`brand${dark ? "" : ""}`}>
      <span className="brand-mark">
        <Zap size={17} fill="currentColor" />
      </span>
      <span>
        AutoPilot{" "}
        <span style={{ color: dark ? "#a7a0ff" : "#8185a0", fontWeight: 500 }}>
          Web
        </span>
      </span>
    </div>
  );
}

type AuthForm = { name: string; email: string; password: string };
function AuthScreen({ setupRequired }: { setupRequired: boolean }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const form = useForm<AuthForm>({
    defaultValues: { name: "", email: "", password: "" },
  });
  const mutation = useMutation({
    mutationFn: (values: AuthForm) =>
      post<{ user: User }>(
        setupRequired ? "/api/setup" : "/api/auth/login",
        setupRequired
          ? values
          : { email: values.email, password: values.password },
      ),
    onSuccess: async (result) => {
      setError("");
      queryClient.setQueryData(["me"], result);
      await queryClient.invalidateQueries({ queryKey: ["setup"] });
    },
    onError: (cause: Error) => setError(cause.message),
  });
  return (
    <main className="auth-screen">
      <section className="auth-card">
        <Brand />
        <h1>{setupRequired ? "Set up your workspace" : "Welcome back"}</h1>
        <p>
          {setupRequired
            ? "Create the first administrator account to secure this installation."
            : "Sign in to your authorized browser workspace."}
        </p>
        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}
        <form
          className="auth-form"
          onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
        >
          {setupRequired && (
            <div className="form-field">
              <label htmlFor="admin-name">Your name</label>
              <input
                id="admin-name"
                autoComplete="name"
                {...form.register("name", { required: "Enter your name." })}
              />
              {form.formState.errors.name && (
                <span className="alert-text">
                  {form.formState.errors.name.message}
                </span>
              )}
            </div>
          )}
          <div className="form-field">
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              {...form.register("email", { required: "Enter your email." })}
            />
          </div>
          <div className="form-field">
            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              type="password"
              autoComplete={setupRequired ? "new-password" : "current-password"}
              required
              minLength={setupRequired ? 14 : 1}
              {...form.register("password", {
                required: "Enter your password.",
                ...(setupRequired
                  ? {
                      minLength: {
                        value: 14,
                        message: "Use at least 14 characters.",
                      },
                    }
                  : {}),
              })}
            />
            {setupRequired && (
              <span className="form-hint">
                Use at least 14 characters. Passwords are hashed before storage.
              </span>
            )}
          </div>
          <button className="primary-button" disabled={mutation.isPending}>
            {mutation.isPending ? (
              <LoaderCircle size={15} className="animate-spin" />
            ) : (
              <ShieldCheck size={15} />
            )}
            {setupRequired ? "Create administrator" : "Sign in"}
          </button>
        </form>
        <div className="auth-footer">
          Self-hosted · Role protected · Authorized targets only
        </div>
      </section>
    </main>
  );
}

type AutomationForm = {
  name: string;
  description: string;
  targetUrl: string;
  approvedHosts: string;
  additionalUrls: string;
  mode: string;
  workflowId: string;
  browser: string;
  maxDurationSeconds: number;
  maxActions: number;
  intervalSeconds: number;
  enabled: boolean;
};

function AutomationModal({
  initial,
  workflows,
  onClose,
  onSaved,
}: {
  initial?: Automation | null;
  workflows: WorkflowRecord[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [error, setError] = useState("");
  const form = useForm<AutomationForm>({
    defaultValues: initial
      ? {
          name: initial.name,
          description: initial.description,
          targetUrl: initial.targetUrl,
          approvedHosts: initial.approvedHosts.join(", "),
          additionalUrls: initial.additionalUrls.join("\n"),
          mode: initial.mode,
          workflowId: initial.workflowId ?? "",
          browser: initial.browser,
          maxDurationSeconds: initial.maxDurationSeconds,
          maxActions: initial.maxActions,
          intervalSeconds: initial.intervalSeconds,
          enabled: initial.enabled,
        }
      : {
          name: "",
          description: "",
          targetUrl: "",
          approvedHosts: "",
          additionalUrls: "",
          mode: "SCROLL_REFRESH",
          workflowId: "",
          browser: "CHROMIUM",
          maxDurationSeconds: 300,
          maxActions: 30,
          intervalSeconds: 30,
          enabled: true,
        },
  });
  const fixture = useMutation({
    mutationFn: () => api<{ url: string }>("/api/fixture/url"),
    onSuccess: (value) => {
      form.setValue("targetUrl", value.url, { shouldDirty: true });
      form.setValue("approvedHosts", "localhost", { shouldDirty: true });
    },
  });
  const mutation = useMutation({
    mutationFn: (values: AutomationForm) => {
      let target: URL;
      try {
        target = new URL(values.targetUrl);
      } catch {
        throw new Error("Enter a valid HTTP or HTTPS URL.");
      }
      const approvedHosts = [
        ...new Set(
          values.approvedHosts
            .split(/[\s,]+/)
            .map((host) => host.trim().toLowerCase())
            .filter(Boolean),
        ),
      ];
      if (!approvedHosts.includes(target.hostname.toLowerCase()))
        approvedHosts.unshift(target.hostname.toLowerCase());
      const body = {
        name: values.name,
        description: values.description,
        targetUrl: target.toString(),
        approvedHosts,
        additionalUrls: values.additionalUrls
          .split(/\r?\n/)
          .map((url) => url.trim())
          .filter(Boolean),
        mode: values.mode,
        workflowId: values.workflowId || null,
        browser: values.browser,
        maxDurationSeconds: Number(values.maxDurationSeconds),
        maxActions: Number(values.maxActions),
        intervalSeconds: Number(values.intervalSeconds),
        viewport: { width: 1365, height: 900 },
        workflow: [],
        enabled: true,
      };
      return initial
        ? api<Automation>(`/api/automations/${initial.id}`, {
            method: "PATCH",
            body: JSON.stringify(body),
          })
        : post<Automation>("/api/automations", body);
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (cause: Error) => setError(cause.message),
  });
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="automation-modal-title"
      >
        <header className="modal-head">
          <div>
            <h2 id="automation-modal-title">
              {initial ? "Edit automation" : "New automation"}
            </h2>
            <p>Configure a bounded check for an explicitly approved site.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <X size={17} />
          </button>
        </header>
        <form
          onSubmit={form.handleSubmit((values) => {
            setError("");
            mutation.mutate(values);
          })}
        >
          <div className="modal-body">
            {(error || fixture.error) && (
              <div className="error-banner" role="alert">
                {error || (fixture.error as Error).message}
              </div>
            )}
            <div className="form-grid">
              <div className="form-field full">
                <label htmlFor="automation-name">Name</label>
                <input
                  id="automation-name"
                  placeholder="Product page availability"
                  {...form.register("name", {
                    required: "Enter a name.",
                    maxLength: 120,
                  })}
                />
              </div>
              <div className="form-field full">
                <label htmlFor="automation-target">Target URL</label>
                <input
                  id="automation-target"
                  type="url"
                  placeholder="https://example.com/status"
                  {...form.register("targetUrl", { required: "Enter a URL." })}
                />
                <span className="form-hint">
                  Only HTTP or HTTPS destinations on the approved host list can
                  run.
                </span>
              </div>
              <div className="form-field full">
                <label htmlFor="automation-hosts">Approved hosts</label>
                <input
                  id="automation-hosts"
                  placeholder="example.com, status.example.com"
                  {...form.register("approvedHosts", {
                    required: "Add the target host.",
                  })}
                />
              </div>
              <div className="form-field full">
                <label htmlFor="automation-more">Additional tab URLs</label>
                <textarea
                  id="automation-more"
                  placeholder="One URL per line (up to 9)"
                  {...form.register("additionalUrls")}
                />
                <span className="form-hint">
                  Each host must also appear in the approved host list.
                </span>
              </div>
              <div className="form-field">
                <label htmlFor="automation-mode">Mode</label>
                <select id="automation-mode" {...form.register("mode")}>
                  <option value="SCROLL_REFRESH">Scroll & refresh</option>
                  <option value="DEEP_READER">Deep reader</option>
                  <option value="TAB_SWITCHING">Tab switching</option>
                  <option value="SMART_BROWSE">Smart browse</option>
                  <option value="WORKFLOW">Workflow</option>
                  <option value="CUSTOM_LOGIC">Custom logic</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="workflow-select">Saved workflow</label>
                <select id="workflow-select" {...form.register("workflowId")}>
                  <option value="">No workflow</option>
                  {workflows.map((workflow) => (
                    <option key={workflow.id} value={workflow.id}>
                      {workflow.name} · v{workflow.version}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="automation-browser">Browser</label>
                <select id="automation-browser" {...form.register("browser")}>
                  <option value="CHROMIUM">Chromium</option>
                  <option value="FIREFOX" disabled>
                    Firefox (not enabled)
                  </option>
                  <option value="WEBKIT" disabled>
                    WebKit (not enabled)
                  </option>
                </select>
                <span className="form-hint">
                  Chromium is installed and receives DNS pinning.
                </span>
              </div>
              <div className="form-field">
                <label htmlFor="automation-duration">Deadline (seconds)</label>
                <input
                  id="automation-duration"
                  type="number"
                  min="10"
                  max="3600"
                  {...form.register("maxDurationSeconds", {
                    valueAsNumber: true,
                  })}
                />
              </div>
              <div className="form-field">
                <label htmlFor="automation-actions">Action limit</label>
                <input
                  id="automation-actions"
                  type="number"
                  min="1"
                  max="500"
                  {...form.register("maxActions", { valueAsNumber: true })}
                />
              </div>
              <div className="form-field">
                <label htmlFor="automation-interval">Interval (seconds)</label>
                <input
                  id="automation-interval"
                  type="number"
                  min="1"
                  max="3600"
                  {...form.register("intervalSeconds", { valueAsNumber: true })}
                />
              </div>
              {process.env.NEXT_PUBLIC_ENABLE_FIXTURE === "true" && (
                <div className="form-field" style={{ alignContent: "end" }}>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => fixture.mutate()}
                    disabled={fixture.isPending}
                  >
                    <Globe2 size={13} />
                    {fixture.isPending
                      ? "Loading fixture…"
                      : "Use local fixture"}
                  </button>
                </div>
              )}
            </div>
            {form.formState.errors.name?.message && (
              <div className="subtle-note alert-text">
                {form.formState.errors.name.message}
              </div>
            )}
          </div>
          <footer className="modal-foot">
            <button
              type="button"
              className="secondary-button"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="primary-button"
              disabled={mutation.isPending}
            >
              {mutation.isPending
                ? "Saving…"
                : initial
                  ? "Save changes"
                  : "Create automation"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

const automationColumn = createColumnHelper<Automation>();

export function AutoPilotApp() {
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [showUserForm, setShowUserForm] = useState(false);
  const [editing, setEditing] = useState<Automation | null>(null);
  const [searchText, setSearchText] = useState("");
  const [liveArtifacts, setLiveArtifacts] = useState<Record<string, string>>(
    {},
  );
  const scheduleForm = useForm<{
    automationId: string;
    cron: string;
    timezone: string;
  }>({
    defaultValues: {
      automationId: "",
      cron: "0 9 * * 1-5",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    },
  });
  const userForm = useForm<{
    name: string;
    email: string;
    password: string;
    role: User["role"];
  }>({
    defaultValues: { name: "", email: "", password: "", role: "OPERATOR" },
  });
  const passwordForm = useForm<{
    currentPassword: string;
    newPassword: string;
  }>({
    defaultValues: { currentPassword: "", newPassword: "" },
  });
  const screen = useUi((state) => state.screen);
  const setScreen = useUi((state) => state.setScreen);
  const setup = useQuery({
    queryKey: ["setup"],
    queryFn: () => api<{ setupRequired: boolean }>("/api/setup/status"),
    retry: false,
  });
  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api<{ user: User }>("/api/auth/me"),
    enabled: setup.data?.setupRequired === false,
    retry: false,
  });
  const authenticated = Boolean(me.data?.user);
  const metrics = useQuery({
    queryKey: ["metrics"],
    queryFn: () => api<Metrics>("/api/health/metrics"),
    enabled: authenticated,
    refetchInterval: 8_000,
  });
  const automationQuery = useQuery({
    queryKey: ["automations"],
    queryFn: () =>
      api<{ items: Automation[]; total: number }>(
        `/api/automations?search=${encodeURIComponent(searchText)}`,
      ),
    enabled: authenticated,
    refetchInterval: 10_000,
  });
  const executionQuery = useQuery({
    queryKey: ["executions"],
    queryFn: () =>
      api<{ items: Execution[]; total: number }>("/api/executions?pageSize=30"),
    enabled: authenticated,
    refetchInterval: 7_000,
  });
  const workflowQuery = useQuery({
    queryKey: ["workflows"],
    queryFn: () => api<WorkflowRecord[]>("/api/workflows"),
    enabled: authenticated,
  });
  const scheduleQuery = useQuery({
    queryKey: ["schedules"],
    queryFn: () => api<ScheduleRecord[]>("/api/schedules"),
    enabled: authenticated,
    refetchInterval: 30_000,
  });
  const teamUsersQuery = useQuery({
    queryKey: ["team-users"],
    queryFn: () => api<TeamUser[]>("/api/admin/users"),
    enabled: authenticated && me.data?.user.role === "ADMIN",
  });
  const executions = executionQuery.data?.items ?? [];
  const automations = automationQuery.data?.items ?? [];
  const activeExecutions = executions.filter((item) =>
    ["STARTING", "RUNNING", "PAUSING", "PAUSED", "RESUMING"].includes(
      item.status,
    ),
  );
  const invalidate = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["automations"] }),
        queryClient.invalidateQueries({ queryKey: ["executions"] }),
        queryClient.invalidateQueries({ queryKey: ["metrics"] }),
        queryClient.invalidateQueries({ queryKey: ["schedules"] }),
      ]),
    [queryClient],
  );
  const startMutation = useMutation({
    mutationFn: (id: string) => post<Execution>(`/api/automations/${id}/start`),
    onSuccess: invalidate,
  });
  const actionMutation = useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: string;
      action: "pause" | "resume" | "stop";
    }) => post(`/api/executions/${id}/${action}`),
    onSuccess: invalidate,
  });
  const archiveMutation = useMutation({
    mutationFn: (id: string) =>
      api(`/api/automations/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
  const duplicateMutation = useMutation({
    mutationFn: async (item: Automation) => {
      const body = {
        name: `${item.name} copy`,
        description: item.description,
        targetUrl: item.targetUrl,
        approvedHosts: item.approvedHosts,
        additionalUrls: item.additionalUrls,
        workflowId: item.workflowId,
        sourceAutomationId: item.id,
        mode: item.mode,
        browser: item.browser,
        maxDurationSeconds: item.maxDurationSeconds,
        maxActions: item.maxActions,
        intervalSeconds: item.intervalSeconds,
        viewport: item.viewport,
        workflow: item.workflow,
        enabled: item.enabled,
      };
      return post<Automation>("/api/automations", body);
    },
    onSuccess: invalidate,
  });
  const createScheduleMutation = useMutation({
    mutationFn: (value: {
      automationId: string;
      cron: string;
      timezone: string;
    }) => post<ScheduleRecord>("/api/schedules", value),
    onSuccess: async () => {
      setShowScheduleForm(false);
      scheduleForm.reset({
        automationId: "",
        cron: "0 9 * * 1-5",
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      });
      await invalidate();
    },
  });
  const scheduleToggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api<ScheduleRecord>(`/api/schedules/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled }),
      }),
    onSuccess: invalidate,
  });
  const scheduleDeleteMutation = useMutation({
    mutationFn: (id: string) =>
      api(`/api/schedules/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
  const createUserMutation = useMutation({
    mutationFn: (value: {
      name: string;
      email: string;
      password: string;
      role: User["role"];
    }) => post<TeamUser>("/api/admin/users", value),
    onSuccess: async () => {
      setShowUserForm(false);
      userForm.reset({ name: "", email: "", password: "", role: "OPERATOR" });
      await queryClient.invalidateQueries({ queryKey: ["team-users"] });
    },
  });
  const updateUserMutation = useMutation({
    mutationFn: ({
      id,
      value,
    }: {
      id: string;
      value: { role?: User["role"]; disabled?: boolean };
    }) =>
      api<TeamUser>(`/api/admin/users/${id}`, {
        method: "PATCH",
        body: JSON.stringify(value),
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["team-users"] }),
  });
  const passwordMutation = useMutation({
    mutationFn: (value: { currentPassword: string; newPassword: string }) =>
      post<{ updated: true }>("/api/auth/password", value),
    onSuccess: () =>
      passwordForm.reset({ currentPassword: "", newPassword: "" }),
  });
  const logoutMutation = useMutation({
    mutationFn: () => post<void>("/api/auth/logout"),
    onSuccess: async () => {
      queryClient.clear();
      await queryClient.invalidateQueries({ queryKey: ["setup"] });
    },
  });

  const activeExecutionIds = activeExecutions
    .map((execution) => execution.id)
    .join(",");
  useEffect(() => {
    if (!authenticated) return;
    const target =
      process.env.NEXT_PUBLIC_API_ORIGIN ?? "http://localhost:3001";
    const socket: Socket = io(`${target}/events`, {
      withCredentials: true,
      transports: ["websocket", "polling"],
    });
    for (const id of activeExecutionIds.split(",").filter(Boolean))
      socket.emit("execution:join", { id });
    socket.on("execution:update", () => void invalidate());
    socket.on(
      "execution:progress",
      () => void queryClient.invalidateQueries({ queryKey: ["executions"] }),
    );
    socket.on(
      "execution:preview",
      (event: { executionId?: string; artifactId?: string }) => {
        if (event.artifactId && event.executionId)
          setLiveArtifacts((current) => ({
            ...current,
            [event.executionId!]: event.artifactId!,
          }));
      },
    );
    return () => {
      socket.disconnect();
    };
  }, [authenticated, activeExecutionIds, invalidate, queryClient]);

  const columns = useMemo(
    () => [
      automationColumn.accessor("name", {
        header: "Automation",
        cell: (info) => (
          <div>
            <div className="table-primary">{info.getValue()}</div>
            <div className="table-secondary">{info.row.original.targetUrl}</div>
          </div>
        ),
      }),
      automationColumn.accessor("mode", {
        header: "Mode",
        cell: (info) => modeLabel(info.getValue()),
      }),
      automationColumn.display({
        id: "schedule",
        header: "Run count",
        cell: (info) => (
          <span>{info.row.original._count?.executions ?? 0} runs</span>
        ),
      }),
      automationColumn.display({
        id: "status",
        header: "Status",
        cell: (info) => (
          <span
            className={`badge ${info.row.original.enabled ? "success" : "warning"}`}
          >
            <span
              className="dot"
              style={{
                width: 6,
                height: 6,
                background: info.row.original.enabled ? "#1caa81" : "#b97918",
              }}
            />
            {info.row.original.enabled ? "enabled" : "disabled"}
          </span>
        ),
      }),
      automationColumn.display({
        id: "actions",
        header: "",
        cell: (info) => (
          <div className="row-actions">
            <button
              className="row-action"
              title="Run now"
              aria-label={`Run ${info.row.original.name}`}
              onClick={() => startMutation.mutate(info.row.original.id)}
              disabled={
                startMutation.isPending || me.data?.user.role === "VIEWER"
              }
            >
              <Play size={14} />
            </button>
            <button
              className="row-action"
              title="Edit"
              aria-label={`Edit ${info.row.original.name}`}
              onClick={() => setEditing(info.row.original)}
              disabled={me.data?.user.role === "VIEWER"}
            >
              <Settings2 size={14} />
            </button>
            <button
              className="row-action"
              title="Duplicate"
              aria-label={`Duplicate ${info.row.original.name}`}
              onClick={() => duplicateMutation.mutate(info.row.original)}
              disabled={me.data?.user.role === "VIEWER"}
            >
              <Plus size={14} />
            </button>
            <button
              className="row-action"
              title="Archive"
              aria-label={`Archive ${info.row.original.name}`}
              onClick={() => {
                if (window.confirm(`Archive “${info.row.original.name}”?`))
                  archiveMutation.mutate(info.row.original.id);
              }}
              disabled={me.data?.user.role === "VIEWER"}
            >
              <Archive size={14} />
            </button>
          </div>
        ),
      }),
    ],
    [startMutation, duplicateMutation, archiveMutation, me.data?.user.role],
  );
  // TanStack Table v8 keeps mutable state behind a stable object and is not compatible with React Compiler memoization.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: automations,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  if (setup.isLoading || (setup.data?.setupRequired === false && me.isLoading))
    return (
      <div className="loading-screen">
        <div>
          <div className="spinner" />
          Connecting to your workspace…
        </div>
      </div>
    );
  if (setup.isError)
    return (
      <div className="auth-screen">
        <section className="auth-card">
          <Brand />
          <h1>AutoPilot API unavailable</h1>
          <p>
            The dashboard could not reach the API. Start the API service and
            refresh this page.
          </p>
          <button
            className="primary-button"
            onClick={() => void setup.refetch()}
          >
            Retry connection
          </button>
        </section>
      </div>
    );
  if (setup.data?.setupRequired) return <AuthScreen setupRequired />;
  if (!authenticated) return <AuthScreen setupRequired={false} />;

  const user = me.data!.user;
  const currentTitle = (
    {
      overview: "Overview",
      automations: "Automations",
      schedules: "Schedules",
      workflows: "Workflow studio",
      history: "Execution history",
      browser: "Browser sessions",
      users: "Workspace users",
      settings: "Account settings",
    } as const
  )[screen];
  const tableRows = table.getRowModel().rows;
  const chartData = [...executions]
    .reverse()
    .slice(-14)
    .map((execution) => ({
      run: new Date(execution.createdAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      actions: execution.actionCount,
      successful: execution.status === "COMPLETED" ? execution.actionCount : 0,
      failed: ["FAILED", "TIMED_OUT"].includes(execution.status)
        ? Math.max(1, execution.actionCount)
        : 0,
    }));
  const quickCreate = () => {
    setEditing(null);
    setShowCreate(true);
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand dark />
        <button className="workspace-switch">
          <span className="workspace-icon">
            <Globe2 size={15} />
          </span>
          <span className="workspace-copy">
            <strong>My workspace</strong>
            <small>Self-hosted environment</small>
          </span>
          <ChevronDown size={14} />
        </button>
        <nav className="nav-section" aria-label="Main navigation">
          <p className="nav-label">Workspace</p>
          <NavItem
            icon={<LayoutDashboard size={16} />}
            label="Overview"
            active={screen === "overview"}
            onClick={() => setScreen("overview")}
          />
          <NavItem
            icon={<Zap size={16} />}
            label="Automations"
            active={screen === "automations"}
            onClick={() => setScreen("automations")}
          />
          <NavItem
            icon={<CalendarDays size={16} />}
            label="Schedules"
            active={screen === "schedules"}
            onClick={() => setScreen("schedules")}
            count={
              scheduleQuery.data?.filter((schedule) => schedule.enabled)
                .length ?? 0
            }
          />
          <NavItem
            icon={<Workflow size={16} />}
            label="Workflow studio"
            active={screen === "workflows"}
            onClick={() => setScreen("workflows")}
          />
        </nav>
        <nav className="nav-section" aria-label="Execution navigation">
          <p className="nav-label">Monitor</p>
          <NavItem
            icon={<FileClock size={16} />}
            label="Execution history"
            active={screen === "history"}
            onClick={() => setScreen("history")}
          />
          <NavItem
            icon={<Globe2 size={16} />}
            label="Browser sessions"
            active={screen === "browser"}
            onClick={() => setScreen("browser")}
            count={activeExecutions.length}
          />
        </nav>
        <nav className="nav-section" aria-label="Account navigation">
          <p className="nav-label">Account</p>
          {user.role === "ADMIN" && (
            <NavItem
              icon={<ShieldCheck size={16} />}
              label="Workspace users"
              active={screen === "users"}
              onClick={() => setScreen("users")}
            />
          )}
          <NavItem
            icon={<Settings2 size={16} />}
            label="Settings"
            active={screen === "settings"}
            onClick={() => setScreen("settings")}
          />
        </nav>
        <div className="sidebar-bottom">
          <div className="avatar">{user.name.slice(0, 1).toUpperCase()}</div>
          <div className="profile-copy">
            <strong>{user.name}</strong>
            <small>{user.role.toLowerCase()}</small>
          </div>
          <button
            className="icon-button"
            title="Sign out"
            aria-label="Sign out"
            onClick={() => logoutMutation.mutate()}
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="breadcrumb">
            <span>AutoPilot Web</span>
            <ArrowDown size={12} style={{ transform: "rotate(-90deg)" }} />
            <strong>{currentTitle}</strong>
          </div>
          <div className="top-actions">
            <span className="health-status">
              <span
                className="dot"
                style={{
                  background: metrics.data?.workerAvailable
                    ? undefined
                    : "#c58b2d",
                }}
              />
              {metrics.data?.workerAvailable
                ? "Worker online"
                : "Worker offline"}
            </span>
            <button
              className="top-action"
              onClick={() => void invalidate()}
              title="Refresh workspace"
            >
              <Activity size={14} />
              Refresh
            </button>
            <button
              className="primary-button"
              onClick={quickCreate}
              disabled={user.role === "VIEWER"}
            >
              <Plus size={15} />
              New automation
            </button>
          </div>
        </header>
        <section className="content">
          <div className="page-heading">
            <div>
              <h1>
                {screen === "overview" ? "Workspace overview" : currentTitle}
              </h1>
              <p>
                {screen === "overview"
                  ? "Monitor authorized automations and recent browser activity."
                  : screen === "automations"
                    ? "Configure bounded browser checks for approved websites."
                    : screen === "schedules"
                      ? "Set recurring runs with an explicit timezone and cron schedule."
                      : screen === "workflows"
                        ? "Build and save reusable deterministic browser steps."
                        : screen === "history"
                          ? "Review persisted runs, errors, and evidence."
                          : screen === "browser"
                            ? "Monitor active browser sessions and their latest preview."
                            : screen === "users"
                              ? "Manage workspace roles and access for team members."
                              : "Manage your session and account access."}
              </p>
            </div>
            <div className="heading-actions">
              {screen === "overview" &&
                process.env.NEXT_PUBLIC_ENABLE_FIXTURE === "true" && (
                  <button
                    className="secondary-button"
                    onClick={() =>
                      window.open(
                        "http://localhost:3002/demo-fixture",
                        "_blank",
                        "noopener,noreferrer",
                      )
                    }
                  >
                    <ExternalLink size={13} />
                    Open test fixture
                  </button>
                )}
              {screen === "automations" && (
                <button
                  className="primary-button"
                  onClick={quickCreate}
                  disabled={user.role === "VIEWER"}
                >
                  <Plus size={14} />
                  Create automation
                </button>
              )}
              {screen === "schedules" && user.role !== "VIEWER" && (
                <button
                  className="primary-button"
                  onClick={() => setShowScheduleForm((open) => !open)}
                  disabled={
                    !automations.some((automation) => automation.enabled)
                  }
                >
                  <Plus size={14} />
                  New schedule
                </button>
              )}
              {screen === "users" && user.role === "ADMIN" && (
                <button
                  className="primary-button"
                  onClick={() => setShowUserForm((visible) => !visible)}
                >
                  <Plus size={14} />
                  New user
                </button>
              )}
              {screen === "workflows" && user.role !== "VIEWER" && (
                <button
                  className="secondary-button"
                  onClick={() => setScreen("automations")}
                >
                  <Zap size={13} />
                  Use in automation
                </button>
              )}
            </div>
          </div>

          {screen === "overview" && (
            <>
              <div className="metrics-grid">
                <MetricCard
                  label="Active sessions"
                  value={metrics.data?.activeSessions ?? "—"}
                  note={`${metrics.data?.queuedTasks ?? 0} tasks queued`}
                  icon={<Activity size={15} />}
                />
                <MetricCard
                  label="Success rate · 24h"
                  value={
                    metrics.data?.successRate === null ||
                    metrics.data?.successRate === undefined
                      ? "—"
                      : `${metrics.data.successRate}%`
                  }
                  note={`${metrics.data?.completedExecutions ?? 0} completed runs`}
                  icon={<Check size={15} />}
                  good
                />
                <MetricCard
                  label="Average duration"
                  value={duration(
                    metrics.data?.averageExecutionDurationMs ?? null,
                  )}
                  note="Completed runs · last 24h"
                  icon={<Clock3 size={15} />}
                />
                <MetricCard
                  label="Worker resources"
                  value={`${metrics.data?.processCpuPercent ?? 0}% CPU`}
                  note={`${metrics.data?.memoryPercentOfHost ?? 0}% host memory`}
                  icon={<Cpu size={15} />}
                />
              </div>
              <div className="dashboard-grid">
                <section className="card section-card">
                  <div className="section-header">
                    <div>
                      <h2 className="card-title">Recent execution activity</h2>
                      <div className="card-subtitle">
                        Actual persisted actions from the latest runs
                      </div>
                    </div>
                    <button
                      className="small-link"
                      onClick={() => setScreen("history")}
                    >
                      View history{" "}
                      <ArrowUpRight
                        size={12}
                        style={{ verticalAlign: "middle" }}
                      />
                    </button>
                  </div>
                  {chartData.length ? (
                    <div className="chart-wrap">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={chartData}
                          margin={{ top: 5, right: 8, bottom: 0, left: -20 }}
                        >
                          <defs>
                            <linearGradient
                              id="runActions"
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="1"
                            >
                              <stop
                                offset="0%"
                                stopColor="#7468e9"
                                stopOpacity={0.24}
                              />
                              <stop
                                offset="95%"
                                stopColor="#7468e9"
                                stopOpacity={0}
                              />
                            </linearGradient>
                          </defs>
                          <CartesianGrid stroke="#eef0f5" vertical={false} />
                          <XAxis
                            dataKey="run"
                            tick={{ fill: "#959cad", fontSize: 9 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fill: "#959cad", fontSize: 9 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            contentStyle={{
                              border: "1px solid #e6e9f0",
                              borderRadius: 9,
                              fontSize: 11,
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="actions"
                            stroke="#695de0"
                            strokeWidth={2}
                            fill="url(#runActions)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="chart-empty">
                      Run an automation to populate this chart.
                    </div>
                  )}
                </section>
                <section className="card section-card">
                  <div className="section-header">
                    <div>
                      <h2 className="card-title">System health</h2>
                      <div className="card-subtitle">
                        Live service connections and resource use
                      </div>
                    </div>
                    <span className="health-status">
                      <span className="dot" />
                      Measured
                    </span>
                  </div>
                  <div className="health-list">
                    <HealthRow
                      icon={<ShieldCheck size={14} />}
                      label="API & database"
                      value={
                        setup.data?.setupRequired
                          ? "Setup required"
                          : "Connected"
                      }
                      good={!setup.data?.setupRequired}
                    />
                    <HealthRow
                      icon={<Zap size={14} />}
                      label="Job queue"
                      value={metrics.data ? "Connected" : "Checking"}
                      good={Boolean(metrics.data)}
                    />
                    <HealthRow
                      icon={<Globe2 size={14} />}
                      label="Browser worker"
                      value={
                        metrics.data?.workerAvailable ? "Available" : "Offline"
                      }
                      good={Boolean(metrics.data?.workerAvailable)}
                    />
                    <HealthRow
                      icon={<Cpu size={14} />}
                      label="Running browsers"
                      value={String(metrics.data?.runningBrowserInstances ?? 0)}
                      good
                    />
                  </div>
                  <div className="subtle-note">
                    Metrics reflect this API process, worker heartbeat, and
                    workspace records.
                  </div>
                </section>
              </div>
              <section className="card table-card">
                <div className="table-head">
                  <div>
                    <h2 className="card-title">Recent runs</h2>
                    <div className="card-subtitle">
                      Most recent execution records in this workspace
                    </div>
                  </div>
                  <button
                    className="small-link"
                    onClick={() => setScreen("history")}
                  >
                    All executions{" "}
                    <ArrowUpRight
                      size={12}
                      style={{ verticalAlign: "middle" }}
                    />
                  </button>
                </div>
                <ExecutionTable items={executions.slice(0, 6)} />
              </section>
            </>
          )}

          {screen === "automations" && (
            <section className="card table-card" style={{ marginTop: 0 }}>
              <div className="table-head">
                <div>
                  <h2 className="card-title">All automations</h2>
                  <div className="card-subtitle">
                    {automationQuery.data?.total ?? 0} configured checks
                  </div>
                </div>
                <div className="search-wrap">
                  <Search size={14} />
                  <input
                    className="search-field"
                    aria-label="Search automations"
                    placeholder="Search automations"
                    value={searchText}
                    onChange={(event) => setSearchText(event.target.value)}
                  />
                </div>
              </div>
              {tableRows.length ? (
                <table className="data-table">
                  <thead>
                    {table.getHeaderGroups().map((group) => (
                      <tr key={group.id}>
                        {group.headers.map((header) => (
                          <th key={header.id}>
                            {header.isPlaceholder
                              ? null
                              : flexRender(
                                  header.column.columnDef.header,
                                  header.getContext(),
                                )}
                          </th>
                        ))}
                      </tr>
                    ))}
                  </thead>
                  <tbody>
                    {tableRows.map((row) => (
                      <tr key={row.id}>
                        {row.getVisibleCells().map((cell) => (
                          <td key={cell.id}>
                            {flexRender(
                              cell.column.columnDef.cell,
                              cell.getContext(),
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <EmptyState
                  icon={<Zap size={20} />}
                  title="No automations yet"
                  text="Create your first authorized browser check."
                  action={
                    user.role !== "VIEWER" ? (
                      <button className="primary-button" onClick={quickCreate}>
                        <Plus size={14} />
                        Create automation
                      </button>
                    ) : undefined
                  }
                />
              )}
            </section>
          )}

          {screen === "schedules" && (
            <section className="card table-card" style={{ marginTop: 0 }}>
              <div className="table-head">
                <div>
                  <h2 className="card-title">Recurring schedules</h2>
                  <div className="card-subtitle">
                    Times are interpreted using each schedule’s IANA timezone.
                  </div>
                </div>
                <span className="badge">
                  {scheduleQuery.data?.filter((schedule) => schedule.enabled)
                    .length ?? 0}{" "}
                  enabled
                </span>
              </div>
              {showScheduleForm && (
                <form
                  className="schedule-form"
                  onSubmit={scheduleForm.handleSubmit((value) =>
                    createScheduleMutation.mutate(value),
                  )}
                >
                  <div className="form-grid">
                    <div className="form-field">
                      <label htmlFor="schedule-automation">Automation</label>
                      <select
                        id="schedule-automation"
                        {...scheduleForm.register("automationId", {
                          required: "Choose an enabled automation.",
                        })}
                      >
                        <option value="">Select automation</option>
                        {automations
                          .filter((automation) => automation.enabled)
                          .map((automation) => (
                            <option key={automation.id} value={automation.id}>
                              {automation.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="form-field">
                      <label htmlFor="schedule-cron">Cron expression</label>
                      <input
                        id="schedule-cron"
                        placeholder="0 9 * * 1-5"
                        {...scheduleForm.register("cron", {
                          required: "Enter a five-field cron expression.",
                        })}
                      />
                      <span className="form-hint">
                        Five fields, minute precision. Example: weekdays at
                        09:00.
                      </span>
                    </div>
                    <div className="form-field">
                      <label htmlFor="schedule-timezone">Timezone</label>
                      <input
                        id="schedule-timezone"
                        placeholder="Asia/Kathmandu"
                        {...scheduleForm.register("timezone", {
                          required: "Enter an IANA timezone.",
                        })}
                      />
                      <span className="form-hint">
                        Defaults to the timezone detected by this browser.
                      </span>
                    </div>
                  </div>
                  {(createScheduleMutation.error ||
                    scheduleForm.formState.errors.automationId ||
                    scheduleForm.formState.errors.cron ||
                    scheduleForm.formState.errors.timezone) && (
                    <div className="error-banner" role="alert">
                      {(createScheduleMutation.error as Error | null)
                        ?.message ??
                        scheduleForm.formState.errors.automationId?.message ??
                        scheduleForm.formState.errors.cron?.message ??
                        scheduleForm.formState.errors.timezone?.message}
                    </div>
                  )}
                  <div className="heading-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setShowScheduleForm(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="primary-button"
                      disabled={createScheduleMutation.isPending}
                    >
                      {createScheduleMutation.isPending
                        ? "Saving…"
                        : "Save schedule"}
                    </button>
                  </div>
                </form>
              )}
              {scheduleQuery.data?.length ? (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Automation</th>
                      <th>Schedule</th>
                      <th>Timezone</th>
                      <th>Next run</th>
                      <th>Last run</th>
                      <th>Status</th>
                      {user.role !== "VIEWER" && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {scheduleQuery.data.map((schedule) => (
                      <tr key={schedule.id}>
                        <td>
                          <div className="table-primary">
                            {schedule.automation.name}
                          </div>
                        </td>
                        <td>
                          <code>{schedule.cron}</code>
                        </td>
                        <td>{schedule.timezone}</td>
                        <td>{friendlyDate(schedule.nextRunAt)}</td>
                        <td>{friendlyDate(schedule.lastRunAt)}</td>
                        <td>
                          <span
                            className={`badge ${schedule.enabled ? "success" : "warning"}`}
                          >
                            {schedule.enabled ? "enabled" : "paused"}
                          </span>
                        </td>
                        {user.role !== "VIEWER" && (
                          <td>
                            <div className="row-actions">
                              <button
                                className="row-action"
                                onClick={() =>
                                  scheduleToggleMutation.mutate({
                                    id: schedule.id,
                                    enabled: !schedule.enabled,
                                  })
                                }
                                disabled={scheduleToggleMutation.isPending}
                                title={
                                  schedule.enabled
                                    ? "Pause schedule"
                                    : "Enable schedule"
                                }
                              >
                                {schedule.enabled ? (
                                  <Pause size={14} />
                                ) : (
                                  <Play size={14} />
                                )}
                              </button>
                              <button
                                className="row-action"
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Delete the schedule for “${schedule.automation.name}”?`,
                                    )
                                  )
                                    scheduleDeleteMutation.mutate(schedule.id);
                                }}
                                disabled={scheduleDeleteMutation.isPending}
                                title="Delete schedule"
                              >
                                <Archive size={14} />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <EmptyState
                  icon={<CalendarDays size={20} />}
                  title="No schedules yet"
                  text="Create a recurring schedule for an enabled automation."
                  action={
                    user.role !== "VIEWER" &&
                    automations.some((automation) => automation.enabled) ? (
                      <button
                        className="primary-button"
                        onClick={() => setShowScheduleForm(true)}
                      >
                        <Plus size={14} />
                        New schedule
                      </button>
                    ) : undefined
                  }
                />
              )}
              {(scheduleToggleMutation.error ||
                scheduleDeleteMutation.error) && (
                <p className="subtle-note alert-text" role="alert">
                  Schedule change failed:{" "}
                  {
                    (
                      (scheduleToggleMutation.error ||
                        scheduleDeleteMutation.error) as Error
                    ).message
                  }
                </p>
              )}
            </section>
          )}

          {screen === "users" && user.role === "ADMIN" && (
            <section className="card table-card" style={{ marginTop: 0 }}>
              <div className="table-head">
                <div>
                  <h2 className="card-title">Workspace users</h2>
                  <div className="card-subtitle">
                    Passwords are stored as hashes. Disabled users lose all
                    sessions.
                  </div>
                </div>
                <span className="badge">
                  {teamUsersQuery.data?.length ?? 0} members
                </span>
              </div>
              {showUserForm && (
                <form
                  className="schedule-form"
                  onSubmit={userForm.handleSubmit((value) =>
                    createUserMutation.mutate(value),
                  )}
                >
                  <div className="form-grid">
                    <div className="form-field">
                      <label htmlFor="team-user-name">Name</label>
                      <input
                        id="team-user-name"
                        autoComplete="name"
                        {...userForm.register("name", {
                          required: true,
                          maxLength: 100,
                        })}
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor="team-user-email">Email</label>
                      <input
                        id="team-user-email"
                        type="email"
                        autoComplete="email"
                        {...userForm.register("email", { required: true })}
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor="team-user-password">
                        Temporary password
                      </label>
                      <input
                        id="team-user-password"
                        type="password"
                        autoComplete="new-password"
                        minLength={14}
                        {...userForm.register("password", {
                          required: true,
                          minLength: 14,
                          maxLength: 256,
                        })}
                      />
                      <span className="form-hint">
                        Share this securely. The new user can change it in
                        Account settings.
                      </span>
                    </div>
                    <div className="form-field">
                      <label htmlFor="team-user-role">Role</label>
                      <select
                        id="team-user-role"
                        {...userForm.register("role")}
                      >
                        <option value="OPERATOR">Operator</option>
                        <option value="VIEWER">Viewer</option>
                        <option value="ADMIN">Administrator</option>
                      </select>
                    </div>
                  </div>
                  {createUserMutation.error && (
                    <div className="error-banner" role="alert">
                      {(createUserMutation.error as Error).message}
                    </div>
                  )}
                  <div className="heading-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setShowUserForm(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="primary-button"
                      disabled={createUserMutation.isPending}
                    >
                      {createUserMutation.isPending
                        ? "Creating…"
                        : "Create user"}
                    </button>
                  </div>
                </form>
              )}
              {teamUsersQuery.data?.length ? (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Created</th>
                      <th>Access</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teamUsersQuery.data.map((member) => (
                      <tr key={member.id}>
                        <td>
                          <div className="table-primary">{member.name}</div>
                        </td>
                        <td>{member.email}</td>
                        <td>
                          <select
                            aria-label={`Role for ${member.name}`}
                            value={member.role}
                            disabled={
                              member.id === user.id ||
                              updateUserMutation.isPending
                            }
                            onChange={(event) =>
                              updateUserMutation.mutate({
                                id: member.id,
                                value: {
                                  role: event.target.value as User["role"],
                                },
                              })
                            }
                          >
                            <option value="ADMIN">Administrator</option>
                            <option value="OPERATOR">Operator</option>
                            <option value="VIEWER">Viewer</option>
                          </select>
                        </td>
                        <td>
                          <span
                            className={`badge ${member.disabledAt ? "warning" : "success"}`}
                          >
                            {member.disabledAt ? "disabled" : "active"}
                          </span>
                        </td>
                        <td>{friendlyDate(member.createdAt)}</td>
                        <td>
                          <button
                            className="row-action"
                            title={
                              member.disabledAt
                                ? "Enable account"
                                : "Disable account"
                            }
                            aria-label={`${member.disabledAt ? "Enable" : "Disable"} ${member.name}`}
                            disabled={
                              member.id === user.id ||
                              updateUserMutation.isPending
                            }
                            onClick={() =>
                              updateUserMutation.mutate({
                                id: member.id,
                                value: { disabled: !member.disabledAt },
                              })
                            }
                          >
                            {member.disabledAt ? (
                              <Play size={14} />
                            ) : (
                              <Pause size={14} />
                            )}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <EmptyState
                  icon={<ShieldCheck size={20} />}
                  title="No workspace users"
                  text="Create an operator or viewer account to share this workspace."
                />
              )}
              {teamUsersQuery.error && (
                <p className="subtle-note alert-text" role="alert">
                  User list unavailable:{" "}
                  {(teamUsersQuery.error as Error).message}
                </p>
              )}
              {updateUserMutation.error && (
                <p className="subtle-note alert-text" role="alert">
                  User change failed:{" "}
                  {(updateUserMutation.error as Error).message}
                </p>
              )}
            </section>
          )}

          {screen === "workflows" && (
            <WorkflowStudio
              workflows={workflowQuery.data ?? []}
              canEdit={user.role !== "VIEWER"}
              onSaved={() =>
                void queryClient.invalidateQueries({ queryKey: ["workflows"] })
              }
            />
          )}
          {screen === "history" && (
            <section className="card table-card" style={{ marginTop: 0 }}>
              <div className="table-head">
                <div>
                  <h2 className="card-title">Execution records</h2>
                  <div className="card-subtitle">
                    Persisted run state and available evidence
                  </div>
                </div>
                <span className="badge">
                  {executionQuery.data?.total ?? 0} total
                </span>
              </div>
              <ExecutionTable
                items={executions}
                detailed
                onAction={(id, action) => actionMutation.mutate({ id, action })}
              />
            </section>
          )}
          {screen === "browser" && (
            <BrowserSessions
              items={activeExecutions}
              onAction={(id, action) => actionMutation.mutate({ id, action })}
              liveArtifacts={liveArtifacts}
            />
          )}
          {screen === "settings" && (
            <>
              <section className="card section-card" style={{ maxWidth: 620 }}>
                <div className="section-header">
                  <div>
                    <h2 className="card-title">Account and session</h2>
                    <div className="card-subtitle">
                      Your current workspace identity and access role
                    </div>
                  </div>
                  <span className="badge success">
                    {user.role.toLowerCase()}
                  </span>
                </div>
                <div className="health-list">
                  <HealthRow
                    icon={<UserIcon name={user.name} />}
                    label="Name"
                    value={user.name}
                    good
                  />
                  <HealthRow
                    icon={<Bell size={14} />}
                    label="Email"
                    value={user.email}
                    good
                  />
                  <HealthRow
                    icon={<ShieldCheck size={14} />}
                    label="Permission role"
                    value={user.role.toLowerCase()}
                    good
                  />
                </div>
                <button
                  className="secondary-button danger-button"
                  style={{ marginTop: 18 }}
                  onClick={() => logoutMutation.mutate()}
                  disabled={logoutMutation.isPending}
                >
                  <LogOut size={14} />
                  Sign out and revoke session
                </button>
              </section>
              <section
                className="card section-card"
                style={{ maxWidth: 620, marginTop: 14 }}
              >
                <div className="section-header">
                  <div>
                    <h2 className="card-title">Change password</h2>
                    <div className="card-subtitle">
                      Other active sessions will be revoked.
                    </div>
                  </div>
                </div>
                <form
                  onSubmit={passwordForm.handleSubmit((value) =>
                    passwordMutation.mutate(value),
                  )}
                  style={{ display: "grid", gap: 13 }}
                >
                  <div className="form-field">
                    <label htmlFor="current-password">Current password</label>
                    <input
                      id="current-password"
                      type="password"
                      autoComplete="current-password"
                      {...passwordForm.register("currentPassword", {
                        required: true,
                      })}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="new-password">New password</label>
                    <input
                      id="new-password"
                      type="password"
                      autoComplete="new-password"
                      minLength={14}
                      {...passwordForm.register("newPassword", {
                        required: true,
                        minLength: 14,
                        maxLength: 256,
                      })}
                    />
                    <span className="form-hint">
                      Use at least 14 characters and choose a new value.
                    </span>
                  </div>
                  {passwordMutation.error && (
                    <div className="error-banner" role="alert">
                      {(passwordMutation.error as Error).message}
                    </div>
                  )}
                  {passwordMutation.isSuccess && (
                    <p className="subtle-note" role="status">
                      Password changed. Other sessions were revoked.
                    </p>
                  )}
                  <div className="heading-actions">
                    <button
                      type="submit"
                      className="primary-button"
                      disabled={passwordMutation.isPending}
                    >
                      {passwordMutation.isPending
                        ? "Saving…"
                        : "Change password"}
                    </button>
                  </div>
                </form>
              </section>
            </>
          )}

          {metrics.error && (
            <p className="subtle-note alert-text" role="status">
              Metrics unavailable: {(metrics.error as Error).message}
            </p>
          )}
          {startMutation.error && (
            <p className="subtle-note alert-text" role="alert">
              Run could not be queued: {(startMutation.error as Error).message}
            </p>
          )}
        </section>
      </main>
      {(showCreate || editing) && (
        <AutomationModal
          initial={editing}
          workflows={workflowQuery.data ?? []}
          onClose={() => {
            setShowCreate(false);
            setEditing(null);
          }}
          onSaved={() => {
            setShowCreate(false);
            setEditing(null);
            void invalidate();
          }}
        />
      )}
    </div>
  );
}

function NavItem({
  icon,
  label,
  active,
  onClick,
  count,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
  count?: number;
}) {
  return (
    <button className={`nav-item${active ? " active" : ""}`} onClick={onClick}>
      {icon}
      <span>{label}</span>
      {count ? <span className="nav-count">{count}</span> : null}
    </button>
  );
}

function MetricCard({
  label,
  value,
  note,
  icon,
  good = false,
}: {
  label: string;
  value: string | number;
  note: string;
  icon: React.ReactNode;
  good?: boolean;
}) {
  return (
    <div className="card metric-card">
      <div className="metric-top">
        <span>{label}</span>
        <span className="metric-icon">{icon}</span>
      </div>
      <div className="metric-value">{value}</div>
      <div className={`metric-foot${good ? " good" : ""}`}>{note}</div>
    </div>
  );
}

function HealthRow({
  icon,
  label,
  value,
  good,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  good: boolean;
}) {
  return (
    <div className="health-row">
      <span className="health-label">
        {icon}
        {label}
      </span>
      <span className={good ? "health-status" : "health-value"}>
        {good && <span className="dot" />}
        {value}
      </span>
    </div>
  );
}

function UserIcon({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: 17, color: "#6558df", fontWeight: 700 }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <span style={{ color: "#776bea" }}>{icon}</span>
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
    </div>
  );
}

function ExecutionTable({
  items,
  detailed = false,
  onAction,
}: {
  items: Execution[];
  detailed?: boolean;
  onAction?:
    | ((id: string, action: "pause" | "resume" | "stop") => void)
    | undefined;
}) {
  if (!items.length)
    return (
      <EmptyState
        icon={<FileClock size={20} />}
        title="No runs recorded"
        text="Your execution history will appear here when an automation starts."
      />
    );
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="data-table">
        <thead>
          <tr>
            <th>Automation</th>
            <th>Status</th>
            <th>Mode</th>
            <th>Started</th>
            <th>Duration</th>
            {detailed && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const elapsed =
              item.startedAt && item.completedAt
                ? new Date(item.completedAt).getTime() -
                  new Date(item.startedAt).getTime()
                : null;
            const active = [
              "STARTING",
              "RUNNING",
              "PAUSING",
              "PAUSED",
              "RESUMING",
            ].includes(item.status);
            return (
              <tr key={item.id}>
                <td>
                  <div className="table-primary">
                    {item.automation?.name ?? modeLabel(item.mode)}
                  </div>
                  <div
                    className="table-secondary"
                    title={item.currentUrl ?? item.targetUrl}
                  >
                    {new URL(item.currentUrl ?? item.targetUrl).host}
                  </div>
                  {item.errorMessage && (
                    <div className="table-secondary alert-text">
                      {item.errorMessage}
                    </div>
                  )}
                </td>
                <td>
                  <span className={`badge ${statusClass(item.status)}`}>
                    {statusLabel(item.status)}
                  </span>
                </td>
                <td>{modeLabel(item.mode)}</td>
                <td>{friendlyDate(item.startedAt ?? item.createdAt)}</td>
                <td>{duration(elapsed)}</td>
                {detailed && (
                  <td>
                    <ExecutionActions
                      item={item}
                      active={active}
                      onAction={onAction}
                    />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ExecutionActions({
  item,
  active,
  onAction,
}: {
  item: Execution;
  active: boolean;
  onAction?:
    | ((id: string, action: "pause" | "resume" | "stop") => void)
    | undefined;
}) {
  if (!active || !onAction) return <span className="table-secondary">—</span>;
  const paused = item.status === "PAUSED" || item.status === "PAUSING";
  return (
    <div className="row-actions">
      <button
        className="row-action"
        title={paused ? "Resume" : "Pause"}
        onClick={() => onAction(item.id, paused ? "resume" : "pause")}
      >
        <span className="sr-only">{paused ? "Resume" : "Pause"}</span>
        {paused ? <Play size={14} /> : <Pause size={14} />}
      </button>
      <button
        className="row-action"
        title="Stop"
        onClick={() => {
          if (window.confirm("Stop this browser execution?"))
            onAction(item.id, "stop");
        }}
      >
        <Square size={13} />
      </button>
    </div>
  );
}

function BrowserSessions({
  items,
  onAction,
  liveArtifacts,
}: {
  items: Execution[];
  onAction: (id: string, action: "pause" | "resume" | "stop") => void;
  liveArtifacts: Record<string, string>;
}) {
  if (!items.length)
    return (
      <section className="card">
        <EmptyState
          icon={<Globe2 size={20} />}
          title="No active browser sessions"
          text="Start an automation to see its live session and latest screenshot."
        />
      </section>
    );
  return (
    <div className="execution-list">
      {items.map((item) => (
        <article className="card execution-card" key={item.id}>
          <PreviewImage
            execution={item}
            overrideArtifact={liveArtifacts[item.id]}
          />
          <div className="execution-details">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div className="table-primary">
                {item.automation?.name ?? modeLabel(item.mode)}
              </div>
              <span className={`badge ${statusClass(item.status)}`}>
                {statusLabel(item.status)}
              </span>
            </div>
            <div className="execution-meta">
              <span>{new URL(item.currentUrl ?? item.targetUrl).host}</span>
              <span>·</span>
              <span>{item.actionCount} actions</span>
              <span>·</span>
              <span>Started {friendlyDate(item.startedAt)}</span>
            </div>
            <div className="execution-meta">
              <button
                className="row-action"
                onClick={() =>
                  onAction(
                    item.id,
                    item.status === "PAUSED" || item.status === "PAUSING"
                      ? "resume"
                      : "pause",
                  )
                }
                title={
                  item.status === "PAUSED" || item.status === "PAUSING"
                    ? "Resume"
                    : "Pause"
                }
              >
                {item.status === "PAUSED" || item.status === "PAUSING" ? (
                  <Play size={14} />
                ) : (
                  <Pause size={14} />
                )}
                {item.status === "PAUSED" || item.status === "PAUSING"
                  ? "Resume"
                  : "Pause"}
              </button>
              <button
                className="row-action"
                onClick={() => {
                  if (window.confirm("Stop this browser execution?"))
                    onAction(item.id, "stop");
                }}
                title="Stop"
              >
                <Square size={13} />
                Stop
              </button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

function PreviewImage({
  execution,
  overrideArtifact,
}: {
  execution: Execution;
  overrideArtifact?: string | undefined;
}) {
  const artifact = overrideArtifact ?? execution.artifacts[0]?.id;
  const [preview, setPreview] = useState<{
    artifact: string;
    source: string;
  } | null>(null);
  useEffect(() => {
    if (!artifact) return;
    let localUrl: string | null = null;
    const controller = new AbortController();
    void fetch(`/api/executions/${execution.id}/artifacts/${artifact}`, {
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => {
        if (!blob) return;
        localUrl = URL.createObjectURL(blob);
        setPreview({ artifact, source: localUrl });
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [artifact, execution.id]);
  const source =
    preview && preview.artifact === artifact ? preview.source : null;
  if (source) {
    return (
      <Image
        className="execution-preview"
        src={source}
        alt={`Latest browser preview for ${execution.automation?.name ?? "execution"}`}
        width={480}
        height={270}
        unoptimized
      />
    );
  }
  return (
    <div
      className="execution-preview"
      style={{ display: "grid", placeItems: "center", color: "#8992a3" }}
    >
      <Globe2 size={23} />
    </div>
  );
}
