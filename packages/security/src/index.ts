import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import ipaddr from "ipaddr.js";
import { storedWorkflowValueMarker } from "../../contracts/src/index.js";

const encryptedValuePrefix = "apw1:";

function encryptionKey(): Buffer {
  const encoded = process.env.AUTOPILOT_ENCRYPTION_KEY;
  if (!encoded || !/^[a-fA-F0-9]{64}$/.test(encoded)) {
    throw new Error(
      "AUTOPILOT_ENCRYPTION_KEY must contain exactly 64 hexadecimal characters.",
    );
  }
  return Buffer.from(encoded, "hex");
}

export function assertWorkflowEncryptionConfigured(): void {
  encryptionKey();
}

export function encryptWorkflowValue(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return `${encryptedValuePrefix}${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${ciphertext.toString("base64url")}`;
}

export function decryptWorkflowValue(value: string): string {
  if (!value.startsWith(encryptedValuePrefix)) return value;
  const parts = value.slice(encryptedValuePrefix.length).split(":");
  const [ivText, tagText, ciphertextText] = parts;
  if (parts.length !== 3 || !ivText || !tagText || ciphertextText === undefined)
    throw new Error("Stored workflow value is malformed.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivText, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function storedValueForNode(
  nodeId: unknown,
  previousNodes: unknown[],
): string | undefined {
  const previous = previousNodes.find(
    (candidate) =>
      isObject(candidate) &&
      candidate.id === nodeId &&
      candidate.type === "fill",
  );
  if (
    !isObject(previous) ||
    typeof previous.value !== "string" ||
    !previous.value.startsWith(encryptedValuePrefix)
  )
    return undefined;
  return previous.value;
}

export function encryptWorkflowValues(
  nodes: unknown[],
  previousNodes: unknown[] = [],
): unknown[] {
  return nodes.map((node) => {
    if (
      !isObject(node) ||
      node.type !== "fill" ||
      typeof node.value !== "string"
    )
      return node;
    if (node.value === storedWorkflowValueMarker) {
      const storedValue = storedValueForNode(node.id, previousNodes);
      if (!storedValue)
        throw new Error(
          "A stored workflow value can only be retained from its existing saved step.",
        );
      return { ...node, value: storedValue };
    }
    return { ...node, value: encryptWorkflowValue(node.value) };
  });
}

export function decryptWorkflowValues(nodes: unknown): unknown {
  if (!Array.isArray(nodes)) return nodes;
  return nodes.map((node) => {
    if (
      !isObject(node) ||
      node.type !== "fill" ||
      typeof node.value !== "string"
    )
      return node;
    return { ...node, value: decryptWorkflowValue(node.value) };
  });
}

export function redactWorkflowValues(nodes: unknown): unknown {
  if (!Array.isArray(nodes)) return nodes;
  return nodes.map((node) => {
    if (
      !isObject(node) ||
      node.type !== "fill" ||
      typeof node.value !== "string"
    )
      return node;
    return { ...node, value: storedWorkflowValueMarker };
  });
}

const privateV4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^192\.0\.0\./,
  /^192\.0\.2\./,
  /^198\.18\./,
  /^198\.19\./,
  /^198\.51\.100\./,
  /^203\.0\.113\./,
  /^22[4-9]\./,
  /^23\d\./,
  /^24\d\./,
  /^25[0-5]\./,
];

function isBlockedIp(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "");
  if (isIP(normalized) !== 4 && isIP(normalized) !== 6) return true;
  const parsed = ipaddr.parse(normalized);
  if (parsed.kind() === "ipv4") {
    return (
      privateV4.some((range) => range.test(normalized)) ||
      parsed.range() !== "unicast"
    );
  }
  const ipv6 = parsed as ipaddr.IPv6;
  if (ipv6.isIPv4MappedAddress())
    return isBlockedIp(ipv6.toIPv4Address().toString());
  const text = ipv6.toString().toLowerCase();
  const globallyRoutable = /^[23][0-9a-f]{3}:/i.test(text);
  return (
    !globallyRoutable ||
    parsed.range() !== "unicast" ||
    text.startsWith("2001:db8:") ||
    text.startsWith("2001:0:") ||
    text.startsWith("2002:") ||
    text.startsWith("64:ff9b:")
  );
}

export function normalizeHost(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
}

export function hostIsApproved(host: string, approvedHosts: string[]): boolean {
  const candidate = normalizeHost(host);
  return approvedHosts.some((entry) => {
    const allowed = normalizeHost(entry);
    return candidate === allowed;
  });
}

export async function validateTargetUrl(
  rawUrl: string,
  approvedHosts: string[],
  allowPrivate = false,
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Target URL is invalid.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new Error("Only HTTP and HTTPS targets are allowed.");
  if (url.username || url.password)
    throw new Error("Credentials in target URLs are not allowed.");
  const hostname = normalizeHost(url.hostname);
  if (!hostIsApproved(hostname, approvedHosts))
    throw new Error("Target host is not in the automation allowlist.");
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local")
  ) {
    if (!allowPrivate)
      throw new Error("Private and local destinations are blocked.");
    return url;
  }
  const addresses = isIP(hostname)
    ? [{ address: hostname }]
    : await lookup(hostname, { all: true, verbatim: true });
  if (addresses.length === 0)
    throw new Error("Target host did not resolve to an address.");
  if (!allowPrivate && addresses.some(({ address }) => isBlockedIp(address)))
    throw new Error(
      "Private, link-local, or special-use IP destinations are blocked.",
    );
  return url;
}

export function validateHostAllowlist(
  targetUrl: string,
  hosts: string[],
): string[] {
  const unique = [...new Set(hosts.map(normalizeHost).filter(Boolean))];
  if (unique.length === 0)
    throw new Error("At least one approved host is required.");
  if (unique.some((host) => host.startsWith("*.") || host.includes("*")))
    throw new Error(
      "Wildcard hosts are not supported; list each approved host explicitly.",
    );
  const target = new URL(targetUrl);
  if (!hostIsApproved(target.hostname, unique))
    throw new Error("The target URL host must be included in approved hosts.");
  return unique;
}

export function isDevelopmentLocalFixture(url: URL): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.ENABLE_LOCAL_FIXTURE === "true" &&
    url.protocol === "http:" &&
    url.hostname === "localhost" &&
    url.port === "3002" &&
    url.pathname === "/demo-fixture"
  );
}

export async function validateWebSocketTarget(
  rawUrl: string,
  approvedHosts: string[],
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("WebSocket target is invalid.");
  }
  if (url.protocol !== "ws:" && url.protocol !== "wss:")
    throw new Error(
      "Only WebSocket and secure WebSocket connections are allowed.",
    );
  if (url.username || url.password)
    throw new Error("Credentials in WebSocket URLs are not allowed.");
  const httpUrl = new URL(url.href);
  httpUrl.protocol = url.protocol === "ws:" ? "http:" : "https:";
  await validateTargetUrl(httpUrl.href, approvedHosts, false);
  return url;
}

export async function chromiumResolverRules(
  approvedHosts: string[],
): Promise<string> {
  const rules: string[] = [];
  for (const hostInput of approvedHosts) {
    const host = normalizeHost(hostInput);
    if (host === "localhost") {
      rules.push("MAP localhost 127.0.0.1");
      continue;
    }
    if (isIP(host)) continue;
    const addresses = await lookup(host, { all: true, verbatim: true });
    if (
      !addresses.length ||
      addresses.some(({ address }) => isBlockedIp(address))
    )
      throw new Error(`Approved host ${host} resolves to a blocked address.`);
    const chosen = addresses[0]?.address;
    if (!chosen)
      throw new Error(`Approved host ${host} did not resolve to an address.`);
    rules.push(`MAP ${host} ${isIP(chosen) === 6 ? `[${chosen}]` : chosen}`);
  }
  rules.push("MAP * ~NOTFOUND");
  return rules.join(", ");
}
