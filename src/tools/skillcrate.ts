import type { Finding, Tool } from "../tool.ts";

const PERSONAL_PATH_RE = /\/Users\/[A-Za-z0-9._-]+|\/Volumes\/[A-Za-z0-9._-]+/;

export const skillcrate: Tool = {
  id: "skillcrate",
  checkName: "skillcrate",
  homepage: "https://github.com/LexKurion/skillcrate",
  matches: (path) => /(?:^|\/)SKILL\.md$/i.test(path),
  check: (file) => {
    const findings: Finding[] = [];
    const fm = file.text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fm) {
      findings.push({
        line: 1,
        severity: "error",
        title: "SKILL_MISSING_FRONTMATTER",
        message: "SKILL.md must begin with YAML frontmatter containing `name` and `description`.",
      });
    } else {
      const head = fm[1]!;
      const name = head.match(/^name:\s*(.+)$/m)?.[1]?.trim();
      const desc = head.match(/^description:\s*(.+)$/m)?.[1]?.trim();
      if (!name) {
        findings.push({ line: 2, severity: "error", title: "SKILL_MISSING_NAME", message: "Frontmatter is missing required `name` field." });
      }
      if (!desc || desc.length < 15) {
        findings.push({ line: 2, severity: "warning", title: "SKILL_SHORT_DESCRIPTION", message: "Frontmatter `description` should clearly explain when to trigger the skill (15+ chars)." });
      }
    }

    const lines = file.text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (PERSONAL_PATH_RE.test(lines[i]!)) {
        findings.push({
          line: i + 1,
          severity: "warning",
          title: "SKILL_LOCAL_PATH",
          message: "Contains a machine-specific absolute path. Use relative paths so the skill works for every user.",
        });
      }
    }
    return findings;
  },
};
