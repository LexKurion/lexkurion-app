import { isMcpConfigPath, scanMcpConfig } from "@lexkurion/mcp-safeproxy";
import type { Tool } from "../tool.ts";

export const mcpSafeproxy: Tool = {
  id: "mcp-safeproxy",
  checkName: "mcp-safeproxy",
  homepage: "https://github.com/LexKurion/mcp-safeproxy",
  matches: isMcpConfigPath,
  check: (file) =>
    scanMcpConfig(file.text, file.path).findings.map((f) => ({
      line: f.line,
      severity: f.severity,
      title: f.rule,
      message: f.message,
    })),
};
