import { appJwt, GitHub, isValidSignature } from "./github.ts";
import { describe, reviewPullRequest, type PullRequest } from "./review.ts";
import { TOOLS } from "./tools/index.ts";

export interface Env {
  GITHUB_APP_ID: string;
  GITHUB_PRIVATE_KEY: string;
  GITHUB_WEBHOOK_SECRET: string;
  /** Only set in tests. */
  GITHUB_API_URL?: string;
}

interface PullRequestRef {
  head: { sha: string };
  base: { sha: string };
}

interface WebhookPayload {
  action?: string;
  changes?: { base?: unknown };
  installation?: { id: number };
  repository?: { id: number; full_name: string };
  pull_request?: PullRequestRef;
  check_run?: { pull_requests: PullRequestRef[] };
  check_suite?: { pull_requests: PullRequestRef[] };
}

/** The pull request to check, or undefined when the event asks for nothing. */
export function pullRequestFrom(event: string | null, payload: WebhookPayload): PullRequestRef | undefined {
  const { action } = payload;
  if (event === "pull_request") {
    const wanted =
      action === "opened" ||
      action === "synchronize" ||
      action === "reopened" ||
      (action === "edited" && payload.changes?.base !== undefined);
    return wanted ? payload.pull_request : undefined;
  }
  if (action !== "rerequested") return undefined;
  if (event === "check_run") return payload.check_run?.pull_requests[0];
  if (event === "check_suite") return payload.check_suite?.pull_requests[0];
  return undefined;
}

async function review(env: Env, installationId: number, repositoryId: number, pr: PullRequest): Promise<void> {
  const api = env.GITHUB_API_URL ?? "https://api.github.com";
  const app = new GitHub(api, appJwt(env.GITHUB_APP_ID, env.GITHUB_PRIVATE_KEY));
  const token = await app.installationToken(installationId, repositoryId);
  await reviewPullRequest(new GitHub(api, token), pr, TOOLS);
}

export default {
  async fetch(request: Request, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/" && request.method === "GET") {
      return Response.redirect("https://github.com/LexKurion/lexkurion-app", 302);
    }
    if (pathname !== "/webhook") return new Response("Not found", { status: 404 });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });

    const body = new Uint8Array(await request.arrayBuffer());
    if (!isValidSignature(body, request.headers.get("x-hub-signature-256"), env.GITHUB_WEBHOOK_SECRET)) {
      return new Response("Invalid signature", { status: 401 });
    }

    const payload = JSON.parse(new TextDecoder().decode(body)) as WebhookPayload;
    const event = request.headers.get("x-github-event");
    // GitHub Marketplace asks every App to receive plan changes. The App is free, so there is nothing else to do.
    if (event === "marketplace_purchase") console.log(`Marketplace plan ${payload.action}`);
    const pr = pullRequestFrom(event, payload);
    if (!pr || !payload.installation || !payload.repository) return new Response("Nothing to check", { status: 202 });

    // GitHub waits 10 seconds for an answer, so the work goes on after it.
    const { id, full_name: repo } = payload.repository;
    ctx.waitUntil(
      review(env, payload.installation.id, id, { repo, headSha: pr.head.sha, baseSha: pr.base.sha }).catch((error) => {
        console.error(`Review of ${repo} at ${pr.head.sha} failed: ${describe(error)}`);
      }),
    );
    return new Response("Accepted", { status: 202 });
  },
};
