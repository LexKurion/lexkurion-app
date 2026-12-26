import type { Finding, Tool } from "../tool.ts";

const PROMPTLEAK_PATH = /(?:^|\/)(?:\.env(?:\.[^/]+)?|prompts?\/.+|transcripts?\/.+|.+\.jsonl|.+mcp.*\.json)$/i;
const SKIP_PATH = /(?:^|\/)(?:node_modules|dist|build|\.git)\/|(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/i;

const RULES: Array<{ title: string; message: string; severity: "error" | "warning"; rx: RegExp }> = [
  { title: "PRIVATE_KEY", message: "Private key header found (value redacted). Move it to a secret manager.", severity: "error", rx: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { title: "AWS_ACCESS_KEY", message: "AWS-style access key ID found (value redacted). Rotate and remove from Git.", severity: "error", rx: /\bAKIA[0-9A-Z]{16}\b/ },
  { title: "API_KEY_PREFIX", message: "Provider API key found (value redacted). Use an environment variable instead.", severity: "error", rx: /\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[A-Za-z0-9-]{12,})\b/ },
  { title: "JWT_TOKEN", message: "Hardcoded JWT-style token found (value redacted).", severity: "warning", rx: /\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{8,}\b/ },
];

export const promptleak: Tool = {
  id: "promptleak",
  checkName: "promptleak",
  homepage: "https://github.com/LexKurion/promptleak",
  matches: (path) => PROMPTLEAK_PATH.test(path) && !SKIP_PATH.test(path),
  check: (file) => {
    const findings: Finding[] = [];
    const lines = file.text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      for (const rule of RULES) {
        if (rule.rx.test(line)) {
          findings.push({
            line: i + 1,
            severity: rule.severity,
            title: rule.title,
            message: rule.message,
          });
        }
      }
    }
    return findings.length ? findings : null;
  },
};
