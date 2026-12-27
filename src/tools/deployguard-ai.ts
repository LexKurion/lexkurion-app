import type { Finding, Tool } from "../tool.ts";

const DEPLOY_PATH = /(?:^\.github\/workflows\/.*\.ya?ml$|(?:^|\/)Dockerfile(?:\.[^/]+)?$|(?:^|\/)wrangler\.(?:jsonc?|toml)$|\.tf$)/i;

/** pull_request_target as a trigger: a key, a list item, or written after "on:". Not text inside a script. */
const PR_TARGET = /^\s*pull_request_target\s*(?:[:,\]}]|$)|^\s*-\s*["']?pull_request_target["']?\s*$|^["']?on["']?\s*:.*\bpull_request_target\b/;

export const deployguardAi: Tool = {
  id: "deployguard-ai",
  checkName: "deployguard-ai",
  homepage: "https://github.com/LexKurion/deployguard-ai",
  matches: (path) => DEPLOY_PATH.test(path),
  check: (file) => {
    const findings: Finding[] = [];
    const lines = file.text.split("\n");
    const isWorkflow = /\.ya?ml$/i.test(file.path);
    const isDocker = /Dockerfile/i.test(file.path);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (isWorkflow && /^\s*permissions:\s*write-all\b/i.test(line)) {
        findings.push({
          line: i + 1,
          severity: "warning",
          title: "WORKFLOW_WRITE_ALL",
          message: "Workflow grants `permissions: write-all`. Scope GITHUB_TOKEN permissions to least privilege.",
        });
      }
      if (isWorkflow && PR_TARGET.test(line.replace(/(^|\s)#.*$/, ""))) {
        findings.push({
          line: i + 1,
          severity: "warning",
          title: "PULL_REQUEST_TARGET",
          message: "Trigger uses `pull_request_target`, which runs with base-repo secrets. Never check out untrusted PR code directly.",
        });
      }
      if (isDocker && /^\s*FROM\s+[^\s:@]+:latest\b/i.test(line)) {
        findings.push({
          line: i + 1,
          severity: "warning",
          title: "UNPINNED_IMAGE_TAG",
          message: "Base image uses `:latest`. Pin an immutable version tag or digest for reproducible deploys.",
        });
      }
      if (/\b(?:DROP\s+TABLE|TRUNCATE\s+TABLE?)\b/i.test(line) && !line.trim().startsWith("#")) {
        findings.push({
          line: i + 1,
          severity: "warning",
          title: "DESTRUCTIVE_SQL_IN_DEPLOY",
          message: "Destructive SQL statement detected in deployment file. Confirm backups and rollback steps.",
        });
      }
    }
    return findings;
  },
};
