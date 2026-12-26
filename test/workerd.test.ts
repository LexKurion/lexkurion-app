import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { TOOLS } from "../src/tools/index.ts";
import { COMMITTED_SECRETS, pullRequestEvent, RISKY, startFakeGitHub, webhook } from "./fake-github.ts";

/** Node and Cloudflare's runtime differ, above all in cryptography, so run the whole flow there too. */
it("works in Cloudflare's own runtime", { timeout: 60_000 }, async () => {
  const github = await startFakeGitHub(RISKY);
  const dir = mkdtempSync(join(tmpdir(), "lexkurion-app-"));
  const envFile = join(dir, "test.env");
  writeFileSync(envFile, Object.entries(github.env).map(([key, value]) => `${key}=${JSON.stringify(value)}\n`).join(""));

  const args = ["node_modules/wrangler/bin/wrangler.js", "dev", "--local", "--ip", "127.0.0.1", "--port", "0", "--inspector-port", "0", "--env-file", envFile];
  const wrangler = spawn(process.execPath, args, { env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" } });
  const exited = new Promise((resolve) => wrangler.once("exit", resolve));
  try {
    let log = "";
    const origin = await new Promise<string>((resolve, reject) => {
      const read = (chunk: Buffer) => {
        log += chunk;
        const ready = /Ready on (http:\/\/\S+?:\d+)/.exec(log);
        if (ready?.[1]) resolve(ready[1]);
      };
      wrangler.stdout.on("data", read);
      wrangler.stderr.on("data", read);
      wrangler.once("exit", () => reject(new Error(log)));
    });

    assert.equal((await fetch(webhook("pull_request", pullRequestEvent(), origin, "wrong"))).status, 401);
    assert.equal((await fetch(webhook("pull_request", pullRequestEvent(), origin))).status, 202);
    for (let i = 0; i < 100 && github.checks.length < TOOLS.length; i++) await sleep(100);
    assert.equal(github.checks.length, TOOLS.length, log);
    for (const secret of COMMITTED_SECRETS) assert.ok(!JSON.stringify(github.checks).includes(secret));
  } finally {
    wrangler.kill();
    await exited;
    github.close();
    rmSync(dir, { recursive: true });
  }
});
