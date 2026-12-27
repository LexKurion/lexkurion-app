import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TOOLS } from "../src/tools/index.ts";
import worker, { pullRequestFrom } from "../src/worker.ts";
import { COMMITTED_SECRETS, pullRequestEvent, RISKY, startFakeGitHub, webhook, type Change } from "./fake-github.ts";

async function run(changes: Change[], options?: Parameters<typeof startFakeGitHub>[1]) {
  const github = await startFakeGitHub(changes, options);
  try {
    const work: Promise<unknown>[] = [];
    const response = await worker.fetch(webhook("pull_request", pullRequestEvent()), github.env, {
      waitUntil: (promise) => void work.push(promise),
    });
    assert.equal(response.status, 202);
    await Promise.all(work);
    const byName = Object.fromEntries(github.checks.map((check) => [check.name, check]));
    return { checks: github.checks, byName, requests: github.requests };
  } finally {
    github.close();
  }
}

const migration = (n: number): Change => ({ path: `migrations/${n}.sql`, after: "SELECT 1;\n" });

describe("webhook", () => {
  const env = { GITHUB_APP_ID: "42", GITHUB_PRIVATE_KEY: "", GITHUB_WEBHOOK_SECRET: "test-secret" };
  const ctx = { waitUntil: () => assert.fail("nothing should run") };

  it("refuses a wrong or missing signature", async () => {
    const wrong = webhook("pull_request", pullRequestEvent(), undefined, "other-secret");
    assert.equal((await worker.fetch(wrong, env, ctx)).status, 401);
    const missing = new Request("https://app.test/webhook", { method: "POST", body: "{}" });
    assert.equal((await worker.fetch(missing, env, ctx)).status, 401);
    const unset = webhook("pull_request", pullRequestEvent(), undefined, " ");
    assert.equal((await worker.fetch(unset, { ...env, GITHUB_WEBHOOK_SECRET: "" }, ctx)).status, 401);
  });

  it("acknowledges events it has nothing to do for", async () => {
    for (const [event, payload] of [
      ["ping", {}],
      ["marketplace_purchase", { action: "purchased" }],
      ["pull_request", pullRequestEvent("closed")],
    ] as const) {
      assert.equal((await worker.fetch(webhook(event, payload), env, ctx)).status, 202);
    }
  });

  it("answers other addresses", async () => {
    assert.equal((await worker.fetch(new Request("https://app.test/"), env, ctx)).status, 302);
    assert.equal((await worker.fetch(new Request("https://app.test/x"), env, ctx)).status, 404);
    assert.equal((await worker.fetch(new Request("https://app.test/webhook"), env, ctx)).status, 405);
  });

  it("picks the pull request out of each event", () => {
    const pr = { head: { sha: "h" }, base: { sha: "b" } };
    assert.equal(pullRequestFrom("pull_request", { action: "synchronize", pull_request: pr }), pr);
    assert.equal(pullRequestFrom("pull_request", { action: "edited", pull_request: pr }), undefined);
    assert.equal(pullRequestFrom("pull_request", { action: "edited", changes: { base: {} }, pull_request: pr }), pr);
    assert.equal(pullRequestFrom("check_run", { action: "rerequested", check_run: { pull_requests: [pr] } }), pr);
    assert.equal(pullRequestFrom("check_run", { action: "created", check_run: { pull_requests: [pr] } }), undefined);
    assert.equal(pullRequestFrom("check_suite", { action: "rerequested", check_suite: { pull_requests: [] } }), undefined);
  });
});

describe("review", () => {
  it("reports every tool as its own check, without showing the secrets", async () => {
    const { checks, byName } = await run(RISKY);
    assert.deepEqual(Object.keys(byName).sort(), TOOLS.map((tool) => tool.checkName).sort());
    assert.equal(byName.edgeflag?.conclusion, "neutral");
    assert.equal(byName.mcptrim?.conclusion, "neutral");
    assert.equal(byName["deployguard-ai"]?.conclusion, "neutral");
    for (const name of ["pg-deploycheck", "mcp-safeproxy", "hookvault", "tracegate", "promptleak", "skillcrate"]) {
      assert.equal(byName[name]?.conclusion, "failure", name);
    }
    for (const check of checks) assert.ok(check.output.annotations.length > 0, check.name);
    assert.equal(byName.hookvault?.output.annotations[0]?.start_line, 6);
    for (const secret of COMMITTED_SECRETS) assert.ok(!JSON.stringify(checks).includes(secret));
  });

  it("is green only when everything was checked and clean", async () => {
    assert.equal((await run([migration(1)])).byName["pg-deploycheck"]?.conclusion, "success");
    const { byName } = await run([migration(1), migration(2)], { fail: "migrations/2.sql" });
    assert.equal(byName["pg-deploycheck"]?.conclusion, "neutral");
    assert.equal(byName["pg-deploycheck"]?.output.title, "1 file not checked");
  });

  it("stays within Cloudflare's request limit and says what it left out", async () => {
    const { byName, requests } = await run(Array.from({ length: 80 }, (_, i) => migration(i)));
    assert.ok(requests.length <= 50, String(requests.length));
    assert.equal(byName["pg-deploycheck"]?.conclusion, "neutral");
    assert.match(byName["pg-deploycheck"]?.output.title ?? "", /files not checked/);
  });

  it("shows 50 annotations at most, and says so", async () => {
    const after = Array.from({ length: 60 }, (_, i) => `ALTER TABLE t DROP COLUMN c${i};`).join("\n");
    const output = (await run([{ path: "migrations/1.sql", after }])).byName["pg-deploycheck"]?.output;
    assert.equal(output?.annotations.length, 50);
    assert.match(output?.summary ?? "", /first 50 findings/);
  });

  it("reports nothing when no file belongs to a tool", async () => {
    const { checks, requests } = await run([{ path: "README.md", after: "hi" }]);
    assert.equal(checks.length, 0);
    assert.equal(requests.length, 2);
    assert.equal((await run([{ path: "migrations/1.sql", before: "SELECT 1;" }])).checks.length, 0);
  });
});

describe("settings", () => {
  const off = JSON.stringify({ tools: { hookvault: false } });

  it("switches a tool off from the base branch only", async () => {
    assert.equal((await run(RISKY, { base: { ".github/lexkurion.json": off } })).byName.hookvault, undefined);
    assert.ok((await run(RISKY, { head: { ".github/lexkurion.json": off } })).byName.hookvault);
  });

  it("says when the settings cannot be read", async () => {
    const check = (await run([migration(1)], { base: { ".github/lexkurion.json": "{" } })).byName["pg-deploycheck"];
    assert.equal(check?.conclusion, "neutral");
    assert.match(check?.output.summary ?? "", /not a valid JSON object/);
  });
});

describe("files of other products", () => {
  it("leaves migrations for other databases alone", async () => {
    const drop = "ALTER TABLE users DROP COLUMN email;";
    const prisma = (provider: string) =>
      run([{ path: "prisma/migrations/1/migration.sql", after: drop }], {
        head: { "prisma/migrations/migration_lock.toml": `provider = "${provider}"\n` },
      });
    assert.equal((await prisma("mysql")).checks.length, 0);
    assert.equal((await prisma("postgresql")).checks.length, 1);
    const drizzle = await run([{ path: "drizzle/1.sql", after: drop }], {
      head: { "drizzle/meta/_journal.json": '{"dialect":"sqlite"}' },
    });
    assert.equal(drizzle.checks.length, 0);
  });

  it("leaves another flags.json and another traces folder alone", async () => {
    const { checks } = await run([
      { path: "flags.json", after: '{"flags":{"a":{"state":"ENABLED"}}}' },
      { path: "traces/a.json", after: "{}" },
    ]);
    assert.equal(checks.length, 0);
  });
});

describe("edgeflag", () => {
  it("fails when a valid bundle is broken, and follows a renamed file", async () => {
    const before = '{"version":"1","flags":{"a":{"enabled":true,"killSwitch":false,"fallbackValue":1}}}';
    assert.equal((await run([{ path: "flags.json", before, after: "{" }])).byName.edgeflag?.conclusion, "failure");
    const moved = await run([{ path: "config/flags.json", previousPath: "flags.json", before, after: before.replace("false", "true") }]);
    assert.equal(moved.byName.edgeflag?.output.annotations[0]?.title, "KILL_SWITCH_CHANGED");
  });
});

describe("hookvault", () => {
  it("accepts the starter placeholders", async () => {
    const after = JSON.stringify({ adminToken: "replace_me", sources: { s: { targetUrl: "http://localhost:3000/", scheme: "stripe", secret: "whsec_replace_me" } } });
    assert.equal((await run([{ path: "hookvault.json", after }])).byName.hookvault?.conclusion, "success");
  });
});

describe("promptleak and deployguard-ai", () => {
  const workflow = (after: string) => run([{ path: ".github/workflows/ci.yml", after }]);

  it("report success for a clean file", async () => {
    const { byName } = await run([{ path: "prompts/a.md", after: "hello" }]);
    assert.equal(byName.promptleak?.conclusion, "success");
    assert.equal((await workflow("on: push\n")).byName["deployguard-ai"]?.conclusion, "success");
  });

  it("find pull_request_target in every trigger form", async () => {
    for (const on of [
      "on: pull_request_target",
      "on: [push, pull_request_target]",
      "on: [push,\n  pull_request_target]",
      '"on": { pull_request_target: {} }',
      "on:\n  pull_request_target:",
      "on:\n  - push\n  - pull_request_target # forks",
    ]) {
      assert.equal((await workflow(`${on}\n`)).byName["deployguard-ai"]?.conclusion, "neutral", on);
    }
  });

  it("ignore the words in comments and scripts", async () => {
    const after = [
      "on: push # not pull_request_target",
      "# on: pull_request_target",
      "jobs:",
      "  a:",
      "    if: github.event_name != 'pull_request_target'",
      "    steps:",
      "      - run: echo pull_request_target",
      "      - run: |",
      "          echo on: pull_request_target",
    ].join("\n");
    assert.equal((await workflow(after)).byName["deployguard-ai"]?.conclusion, "success");
  });
});
