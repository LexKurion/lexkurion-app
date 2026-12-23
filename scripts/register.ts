/**
 * Registers the GitHub App from a manifest, so nobody has to fill in GitHub's form or copy keys.
 * Usage: npm run register [organization]
 */
import { randomUUID } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const PORT = 4870;
const SECRETS_FILE = ".secrets.json";
const organization = process.argv[2] ?? "LexKurion";
const state = randomUUID();

const manifest = {
  name: "LexKurion",
  url: "https://github.com/LexKurion/lexkurion-app",
  description:
    "Checks pull requests with the LexKurion open-source developer tools: database migrations, MCP configs, feature flags, webhook configs and AI agent traces.",
  hook_attributes: { url: "https://app.lexkurion.com/webhook", active: true },
  redirect_url: `http://localhost:${PORT}/created`,
  public: true,
  default_permissions: { checks: "write", contents: "read", pull_requests: "read", metadata: "read" },
  default_events: ["pull_request", "check_run", "check_suite"],
};

if (existsSync(SECRETS_FILE)) {
  console.error(`${SECRETS_FILE} already exists. The App seems to be registered. Move the file away to register another.`);
  process.exit(1);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://localhost:${PORT}`);
  const send = (status: number, html: string) => {
    response.writeHead(status, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><title>Register LexKurion</title><body style="font:18px system-ui;margin:4rem">${html}`);
  };

  if (url.pathname === "/") {
    const value = JSON.stringify(manifest).replaceAll("&", "&amp;").replaceAll('"', "&quot;");
    send(
      200,
      `<form method="post" action="https://github.com/organizations/${encodeURIComponent(organization)}/settings/apps/new?state=${state}">
       <input type="hidden" name="manifest" value="${value}">
       <button style="font:inherit;padding:.6rem 1.2rem">Continue to GitHub</button></form>`,
    );
    return;
  }

  const code = url.searchParams.get("code");
  if (url.pathname !== "/created" || !code || url.searchParams.get("state") !== state) {
    send(404, "Not found");
    return;
  }
  const answer = await fetch(`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`, {
    method: "POST",
    headers: { accept: "application/vnd.github+json", "user-agent": "lexkurion-app" },
  });
  if (!answer.ok) {
    send(502, `GitHub answered ${answer.status}. Start again.`);
    return;
  }
  const app = (await answer.json()) as { id: number; pem: string; webhook_secret: string; html_url: string };
  const secrets = {
    GITHUB_APP_ID: String(app.id),
    GITHUB_PRIVATE_KEY: app.pem,
    GITHUB_WEBHOOK_SECRET: app.webhook_secret,
  };
  writeFileSync(SECRETS_FILE, JSON.stringify(secrets), { mode: 0o600, flag: "wx" });
  send(200, "The App is registered. You can close this page.");
  console.log(`Registered: ${app.html_url}`);
  console.log(`The keys are in ${SECRETS_FILE}. Keep it out of Git.`);
  server.close();
  server.closeAllConnections();
});

server.listen(PORT, "127.0.0.1", () => console.log(`Open http://localhost:${PORT}`));
