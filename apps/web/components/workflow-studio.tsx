"use client";

import "@xyflow/react/dist/style.css";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type OnConnect,
} from "@xyflow/react";
import { useMutation } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock3,
  FilePlus2,
  MousePointer2,
  Plus,
  Save,
  Type,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  storedWorkflowValueMarker,
  type WorkflowNode,
} from "@autopilot/contracts";

type WorkflowRecord = {
  id: string;
  name: string;
  description: string;
  version: number;
  nodes: unknown[];
  updatedAt: string;
};
type FlowData = { label: string; step: WorkflowNode };
type FlowNode = Node<FlowData>;
type StepType = WorkflowNode["type"];

const labels: Record<StepType, string> = {
  navigate: "Open page",
  click: "Click element",
  fill: "Fill field",
  wait: "Wait",
  assertText: "Check text",
  screenshot: "Capture screenshot",
  extractText: "Extract text",
};

function stepLabel(step: WorkflowNode): string {
  switch (step.type) {
    case "navigate":
      return step.url;
    case "click":
      return step.selector;
    case "fill":
      return step.selector;
    case "wait":
      return `${step.milliseconds} milliseconds`;
    case "assertText":
      return `“${step.text}”`;
    case "screenshot":
      return "Save a browser screenshot";
    case "extractText":
      return step.key;
  }
}

function toFlowNodes(steps: WorkflowNode[]): FlowNode[] {
  return steps.map((step, index) => ({
    id: step.id,
    type: "default",
    position: { x: 85, y: index * 116 + 26 },
    data: { label: stepLabel(step), step },
  }));
}

function makeStep(type: StepType): WorkflowNode {
  const id = crypto.randomUUID();
  switch (type) {
    case "navigate":
      return { id, type, url: "http://localhost:3002/demo-fixture" };
    case "click":
      return { id, type, selector: "#submit-note" };
    case "fill":
      return { id, type, selector: "#note", value: "Example text" };
    case "wait":
      return { id, type, milliseconds: 1000 };
    case "assertText":
      return { id, type, text: "Page is ready" };
    case "screenshot":
      return { id, type };
    case "extractText":
      return { id, type, selector: "body", key: "pageText" };
  }
}

const saveWorkflow = async (input: {
  name: string;
  description: string;
  nodes: WorkflowNode[];
}) => {
  const response = await fetch("/api/workflows", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = (await response.json()) as {
      error?: unknown;
      message?: unknown;
    };
    const error =
      typeof body.error === "string"
        ? body.error
        : typeof body.message === "string"
          ? body.message
          : `Save failed (${response.status}).`;
    throw new Error(error);
  }
  return response.json() as Promise<WorkflowRecord>;
};

export function WorkflowStudio({
  workflows,
  canEdit,
  onSaved,
}: {
  workflows: WorkflowRecord[];
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [name, setName] = useState("New workflow");
  const [description, setDescription] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [savedText, setSavedText] = useState("");
  const steps = useMemo(() => nodes.map((node) => node.data.step), [nodes]);
  const selected = nodes.find((node) => node.id === selectedNode);
  const mutation = useMutation({
    mutationFn: saveWorkflow,
    onSuccess: (workflow) => {
      setSavedText(`Saved version ${workflow.version}.`);
      setSelectedId(workflow.id);
      onSaved();
    },
    onError: (error: Error) => setSavedText(error.message),
  });

  const loadWorkflow = (workflowId: string) => {
    const workflow = workflows.find((item) => item.id === workflowId);
    if (!workflow) return;
    const parsed = workflow.nodes.filter((item): item is WorkflowNode =>
      Boolean(
        item && typeof item === "object" && "type" in item && "id" in item,
      ),
    );
    setSelectedId(workflow.id);
    setName(workflow.name);
    setDescription(workflow.description);
    setNodes(toFlowNodes(parsed));
    setEdges(
      parsed.slice(1).map((step, index) => ({
        id: `edge-${parsed[index]!.id}-${step.id}`,
        source: parsed[index]!.id,
        target: step.id,
        animated: false,
        type: "smoothstep",
      })),
    );
    setSelectedNode(null);
  };

  const addStep = (type: StepType) => {
    const step = makeStep(type);
    const node: FlowNode = {
      id: step.id,
      type: "default",
      position: { x: 85, y: nodes.length * 116 + 26 },
      data: { label: stepLabel(step), step },
    };
    setNodes((current) => [...current, node]);
    setEdges((current) =>
      current.length
        ? [
            ...current,
            {
              id: `edge-${current[current.length - 1]!.id}-${step.id}`,
              source: current[current.length - 1]!.id,
              target: step.id,
              type: "smoothstep",
            },
          ]
        : current,
    );
    setSelectedNode(step.id);
    setSavedText("");
  };

  const updateSelected = (key: string, value: string) => {
    if (!selected) return;
    const nextValue: string | number =
      key === "milliseconds"
        ? Math.max(0, Math.min(30_000, Number(value) || 0))
        : value;
    setNodes((current) =>
      current.map((node) => {
        if (node.id !== selected.id) return node;
        const step = { ...node.data.step, [key]: nextValue } as WorkflowNode;
        return { ...node, data: { label: stepLabel(step), step } };
      }),
    );
    setSavedText("");
  };

  const moveStep = (offset: -1 | 1) => {
    if (!selected) return;
    const index = nodes.findIndex((node) => node.id === selected.id);
    const target = index + offset;
    if (target < 0 || target >= nodes.length) return;
    const reordered = [...nodes];
    [reordered[index], reordered[target]] = [
      reordered[target]!,
      reordered[index]!,
    ];
    setNodes(
      reordered.map((node, order) => ({
        ...node,
        position: { x: node.position.x, y: order * 116 + 26 },
      })),
    );
    setEdges(
      reordered.slice(1).map((node, order) => ({
        id: `edge-${reordered[order]!.id}-${node.id}`,
        source: reordered[order]!.id,
        target: node.id,
        type: "smoothstep",
      })),
    );
  };

  const removeStep = () => {
    if (!selected) return;
    const remainder = nodes
      .filter((node) => node.id !== selected.id)
      .map((node, index) => ({
        ...node,
        position: { x: node.position.x, y: index * 116 + 26 },
      }));
    setNodes(remainder);
    setEdges(
      remainder.slice(1).map((node, index) => ({
        id: `edge-${remainder[index]!.id}-${node.id}`,
        source: remainder[index]!.id,
        target: node.id,
        type: "smoothstep",
      })),
    );
    setSelectedNode(null);
  };

  const onConnect: OnConnect = (connection) =>
    setEdges((current) => addEdge(connection, current));
  const save = () =>
    mutation.mutate({
      name: name.trim(),
      description: description.trim(),
      nodes: steps,
    });

  return (
    <div className="workflow-layout">
      <section className="workflow-canvas" aria-label="Workflow node canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={(_event, node) => setSelectedNode(node.id)}
          nodesConnectable={false}
          fitView
          fitViewOptions={{ padding: 0.25 }}
        >
          <Background gap={22} color="#e9eaf1" />
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable nodeColor="#766beb" />
        </ReactFlow>
      </section>
      <aside className="card workflow-panel">
        <div className="section-header" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="card-title">Workflow details</h2>
            <div className="card-subtitle">
              Saved as a new immutable version
            </div>
          </div>
          <FilePlus2 size={15} color="#776bea" />
        </div>
        <div className="form-field">
          <label htmlFor="workflow-name">Name</label>
          <input
            id="workflow-name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setSavedText("");
            }}
            disabled={!canEdit}
          />
        </div>
        <div className="form-field">
          <label htmlFor="workflow-description">Description</label>
          <textarea
            id="workflow-description"
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
              setSavedText("");
            }}
            disabled={!canEdit}
          />
        </div>
        {workflows.length > 0 && (
          <div className="form-field">
            <label htmlFor="workflow-load">Load saved version</label>
            <select
              id="workflow-load"
              value={selectedId}
              onChange={(event) => {
                if (event.target.value) loadWorkflow(event.target.value);
                else setSelectedId("");
                setSavedText("");
              }}
            >
              <option value="">Current draft</option>
              {workflows.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · v{item.version}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="workflow-selection">
          <strong>Add a deterministic step</strong>
          <div className="workflow-add">
            <button
              className="secondary-button"
              type="button"
              onClick={() => addStep("navigate")}
              disabled={!canEdit}
            >
              <Globe2Icon />
              Navigate
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => addStep("click")}
              disabled={!canEdit}
            >
              <MousePointer2 size={12} />
              Click
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => addStep("fill")}
              disabled={!canEdit}
            >
              <Type size={12} />
              Fill
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => addStep("wait")}
              disabled={!canEdit}
            >
              <Clock3 size={12} />
              Wait
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => addStep("assertText")}
              disabled={!canEdit}
            >
              <Check size={12} />
              Check
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => addStep("screenshot")}
              disabled={!canEdit}
            >
              <Plus size={12} />
              Shot
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => addStep("extractText")}
              disabled={!canEdit}
            >
              <Type size={12} />
              Extract
            </button>
          </div>
        </div>
        {selected && (
          <div className="workflow-selection">
            <strong>
              {labels[selected.data.step.type]}
              <span style={{ float: "right", color: "#8d96a6" }}>
                {nodes.findIndex((node) => node.id === selected.id) + 1} /{" "}
                {nodes.length}
              </span>
            </strong>
            <StepEditor step={selected.data.step} onChange={updateSelected} />
            <div className="workflow-add" style={{ marginTop: 9 }}>
              <button
                className="secondary-button"
                onClick={() => moveStep(-1)}
                title="Move earlier"
              >
                <ArrowUp size={12} />
              </button>
              <button
                className="secondary-button"
                onClick={() => moveStep(1)}
                title="Move later"
              >
                <ArrowDown size={12} />
              </button>
              <button
                className="secondary-button danger-button"
                onClick={removeStep}
                title="Remove step"
              >
                <X size={12} />
                Remove
              </button>
            </div>
          </div>
        )}
        {savedText && (
          <p
            className={
              savedText.startsWith("Saved") ? "subtle-note" : "alert-text"
            }
            role="status"
          >
            {savedText}
          </p>
        )}
        <button
          className="primary-button"
          onClick={save}
          disabled={!canEdit || mutation.isPending || !name.trim()}
        >
          <Save size={14} />
          {mutation.isPending ? "Saving…" : "Save workflow version"}
        </button>
        {!canEdit && (
          <p className="subtle-note">
            Your viewer role can inspect saved workflows but cannot edit them.
          </p>
        )}
        {steps.length === 0 && (
          <p className="subtle-note">
            Add a step to define a browser workflow. Steps run in the displayed
            order.
          </p>
        )}
      </aside>
    </div>
  );
}

function StepEditor({
  step,
  onChange,
}: {
  step: WorkflowNode;
  onChange: (key: string, value: string) => void;
}) {
  const fields =
    step.type === "navigate"
      ? [{ key: "url", label: "URL", value: step.url, type: "url" }]
      : step.type === "click"
        ? [
            {
              key: "selector",
              label: "CSS selector",
              value: step.selector,
              type: "text",
            },
          ]
        : step.type === "fill"
          ? [
              {
                key: "selector",
                label: "CSS selector",
                value: step.selector,
                type: "text",
              },
              {
                key: "value",
                label: "Text or secret value (encrypted at rest)",
                value: step.value,
                type: "password",
              },
            ]
          : step.type === "wait"
            ? [
                {
                  key: "milliseconds",
                  label: "Milliseconds",
                  value: String(step.milliseconds),
                  type: "number",
                },
              ]
            : step.type === "assertText"
              ? [
                  {
                    key: "text",
                    label: "Text to find",
                    value: step.text,
                    type: "text",
                  },
                ]
              : step.type === "extractText"
                ? [
                    {
                      key: "selector",
                      label: "CSS selector (optional)",
                      value: step.selector ?? "",
                      type: "text",
                    },
                    {
                      key: "key",
                      label: "Result key",
                      value: step.key,
                      type: "text",
                    },
                  ]
                : [];
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {fields.map((field) => {
        const storedValue =
          step.type === "fill" &&
          field.key === "value" &&
          field.value === storedWorkflowValueMarker;
        return (
          <div className="form-field" key={field.key}>
            <label htmlFor={`step-${step.id}-${field.key}`}>
              {field.label}
            </label>
            <input
              id={`step-${step.id}-${field.key}`}
              type={field.type}
              value={storedValue ? "" : field.value}
              placeholder={
                storedValue
                  ? "Saved value is hidden. Enter a new value to replace it."
                  : undefined
              }
              onChange={(event) => onChange(field.key, event.target.value)}
            />
            {storedValue && (
              <span className="form-hint">
                Leave blank to keep the saved encrypted value.
              </span>
            )}
          </div>
        );
      })}
      {step.type === "screenshot" && (
        <span className="form-hint">
          Screenshots are skipped in workflows with fill steps.
        </span>
      )}
    </div>
  );
}

function Globe2Icon() {
  return (
    <span aria-hidden="true" style={{ fontSize: 12 }}>
      ↗
    </span>
  );
}
