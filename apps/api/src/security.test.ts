import { afterEach, describe, expect, it, vi } from "vitest";
import { storedWorkflowValueMarker } from "../../../packages/contracts/src/index.js";
import {
  decryptWorkflowValues,
  encryptWorkflowValues,
  hostIsApproved,
  isDevelopmentLocalFixture,
  redactWorkflowValues,
  validateHostAllowlist,
  validateTargetUrl,
  validateWebSocketTarget,
} from "../../../packages/security/src/index.js";

afterEach(() => vi.unstubAllEnvs());

describe("browser target policy", () => {
  it("matches allowlisted hosts exactly", () => {
    expect(hostIsApproved("docs.example.test", ["docs.example.test"])).toBe(
      true,
    );
    expect(hostIsApproved("sub.docs.example.test", ["docs.example.test"])).toBe(
      false,
    );
    expect(() =>
      validateHostAllowlist("https://docs.example.test", ["*.example.test"]),
    ).toThrow("Wildcard");
  });

  it("rejects loopback HTTP and WebSocket destinations", async () => {
    await expect(
      validateTargetUrl("http://127.0.0.1:9222/json", ["127.0.0.1"]),
    ).rejects.toThrow("blocked");
    await expect(
      validateWebSocketTarget("ws://127.0.0.1:9222/devtools", ["127.0.0.1"]),
    ).rejects.toThrow("blocked");
    await expect(
      validateTargetUrl("http://[::1]:9222/json", ["::1"]),
    ).rejects.toThrow("blocked");
    await expect(
      validateWebSocketTarget("wss://user:secret@docs.example.test/socket", [
        "docs.example.test",
      ]),
    ).rejects.toThrow("Credentials");
  });

  it("allows the local exception only for the enabled fixture URL", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ENABLE_LOCAL_FIXTURE", "true");
    expect(
      isDevelopmentLocalFixture(new URL("http://localhost:3002/demo-fixture")),
    ).toBe(true);
    expect(
      isDevelopmentLocalFixture(new URL("http://localhost:3003/demo-fixture")),
    ).toBe(false);
    expect(
      isDevelopmentLocalFixture(new URL("http://localhost:3002/admin")),
    ).toBe(false);
    vi.stubEnv("ENABLE_LOCAL_FIXTURE", "false");
    expect(
      isDevelopmentLocalFixture(new URL("http://localhost:3002/demo-fixture")),
    ).toBe(false);
  });

  it("rejects URL embedded credentials", async () => {
    await expect(
      validateTargetUrl("https://user:secret@docs.example.test", [
        "docs.example.test",
      ]),
    ).rejects.toThrow("Credentials");
  });
});

describe("workflow value protection", () => {
  it("encrypts fill values, preserves an existing hidden value, and redacts responses", () => {
    vi.stubEnv("AUTOPILOT_ENCRYPTION_KEY", "0123456789abcdef".repeat(4));
    const nodes = [
      {
        id: "fill-1",
        type: "fill",
        selector: "#password",
        value: "sensitive-example",
      },
    ];
    const encrypted = encryptWorkflowValues(nodes);
    expect(JSON.stringify(encrypted)).not.toContain("sensitive-example");
    expect((decryptWorkflowValues(encrypted) as typeof nodes)[0]?.value).toBe(
      "sensitive-example",
    );
    expect((redactWorkflowValues(encrypted) as typeof nodes)[0]?.value).toBe(
      storedWorkflowValueMarker,
    );

    const retained = encryptWorkflowValues(
      [{ ...nodes[0], value: storedWorkflowValueMarker }],
      encrypted,
    );
    expect(JSON.stringify(retained)).toBe(JSON.stringify(encrypted));
  });
});
