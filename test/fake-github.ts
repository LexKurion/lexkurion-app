import { createHmac, createVerify, generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { CheckRun } from "../src/github.ts";

// GitHub hands out keys in this same PKCS#1 format.
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

export const BASE = "b".repeat(40);
export const HEAD = "a".repeat(40);
const MERGE_BASE = "c".repeat(40);

export interface Change {
  path: string;
  before?: string;
  after?: string;
  previousPath?: string;
}

/** A GitHub API with one pull request in the private repository acme/shop. */
export async function startFakeGitHub(changes: Change[], options: { base?: Record<string, string>; head?: Record<string, string>; fail?: string } = {}) {
  const checks: CheckRun[] = [];
  const requests: string[] = [];
  const files = new Map<string, string>();
  for (const [path, text] of Object.entries(options.base ?? {})) files.set(`${BASE}:${path}`, text);
  for (const [path, text] of Object.entries(options.head ?? {})) files.set(`${HEAD}:${path}`, text);
  for (const { path, previousPath, before, after } of changes) {
    if (before !== undefined) files.set(`${MERGE_BASE}:${previousPath ?? path}`, before);
    if (after !== undefined) files.set(`${HEAD}:${path}`, after);
  }

  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const url = new URL(request.url ?? "/", "http://fake");
    requests.push(`${request.method} ${url.pathname}`);
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(typeof value === "string" ? value : JSON.stringify(value));
    };
    const token = request.headers.authorization?.replace("Bearer ", "") ?? "";

    if (url.pathname === "/app/installations/7/access_tokens") {
      const [header, claims, signature] = token.split(".");
      const good = createVerify("RSA-SHA256").update(`${header}.${claims}`).verify(publicKey, signature ?? "", "base64url");
      const { iss } = JSON.parse(Buffer.from(claims ?? "", "base64url").toString()) as { iss: string };
      const { repository_ids } = JSON.parse(body) as { repository_ids: number[] };
      return good && iss === "42" && repository_ids[0] === 9 ? send(201, { token: "repo-token" }) : send(401, {});
    }
    if (token !== "repo-token") return send(401, {});
    if (url.pathname === `/repos/acme/shop/compare/${BASE}...${HEAD}`) {
      return send(200, {
        merge_base_commit: { sha: MERGE_BASE },
        files: changes.map((c) => ({
          filename: c.path,
          previous_filename: c.previousPath,
          status: c.after === undefined ? "removed" : c.previousPath ? "renamed" : c.before === undefined ? "added" : "modified",
        })),
      });
    }
    if (url.pathname.startsWith("/repos/acme/shop/contents/")) {
      const path = decodeURIComponent(url.pathname.slice("/repos/acme/shop/contents/".length));
      if (path === options.fail) return send(500, {});
      const text = files.get(`${url.searchParams.get("ref")}:${path}`);
      return text === undefined ? send(404, {}) : send(200, text);
    }
    if (url.pathname === "/repos/acme/shop/check-runs" && request.method === "POST") {
      checks.push(JSON.parse(body) as CheckRun);
      return send(201, {});
    }
    return send(404, {});
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  return {
    checks,
    requests,
    env: {
      GITHUB_APP_ID: "42",
      GITHUB_PRIVATE_KEY: privateKey,
      GITHUB_WEBHOOK_SECRET: "test-secret",
      GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    },
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

export function pullRequestEvent(action = "opened"): Record<string, unknown> {
  return {
    action,
    installation: { id: 7 },
    repository: { id: 9, full_name: "acme/shop" },
    pull_request: { head: { sha: HEAD }, base: { sha: BASE } },
  };
}

export function webhook(event: string, payload: object, origin = "https://app.test", secret = "test-secret"): Request {
  const body = JSON.stringify(payload);
  return new Request(`${origin}/webhook`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-github-event": event,
      "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
    },
    body,
  });
}

const SECRET = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
const flags = (killSwitch: boolean) =>
  JSON.stringify({ version: "1", flags: { checkout: { enabled: true, killSwitch, fallbackValue: false } } }, null, 2);

/** One risky change for every tool. */
export const RISKY: Change[] = [
  { path: "migrations/002_drop.sql", after: "ALTER TABLE users DROP COLUMN email;\n" },
  {
    path: ".mcp.json",
    after: JSON.stringify({
      mcpServers: {
        github: { command: "npx", args: ["github-mcp"], env: { GITHUB_TOKEN: SECRET } },
        notion: { command: "npx", args: ["notion-mcp"] },
        playwright: { command: "npx", args: ["playwright-mcp"] },
        postgres: { command: "npx", args: ["postgres-mcp"] },
      },
    }, null, 2),
  },
  { path: "flags.json", before: flags(false), after: flags(true) },
  { path: "hookvault.json", after: JSON.stringify({ sources: { stripe: { targetUrl: "http://localhost:3000/hook", scheme: "stripe", secret: "whsec_9f8e7d6c5b4a39281706" } } }, null, 2) },
  { path: "tracegate.config.json", after: JSON.stringify({ rules: "none" }) },
  { path: ".github/workflows/deploy.yml", after: "on: pull_request_target\npermissions: write-all\n" },
  { path: "skills/demo/SKILL.md", after: "# No frontmatter\nRead /Users/dev/secret\n" },
];
export const COMMITTED_SECRETS = [SECRET, "whsec_9f8e7d6c5b4a39281706"];
