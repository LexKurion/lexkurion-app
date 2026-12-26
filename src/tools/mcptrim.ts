import { isObject, lineOf, parseJson, type Finding, type Tool } from "../tool.ts";

const MCP_PATH = /(?:^|\/)(?:\.mcp\.json|\.cursor\/mcp\.json|\.vscode\/mcp\.json|mcp_config\.json)$/i;
const BUDGET_TOKENS = 12_000;

function estimateServerTokens(name: string, cfg: Record<string, unknown>): number {
  if (cfg.disabled === true || cfg.enabled === false) return 0;
  if (Array.isArray(cfg.tools) && cfg.tools.length > 0) {
    return Math.max(1, Math.ceil(JSON.stringify(cfg.tools).length / 4));
  }
  const args = Array.isArray(cfg.args) ? cfg.args.join(" ") : "";
  const id = `${name} ${args}`.toLowerCase();
  if (/github|gitlab|notion|linear|slack|jira/.test(id)) return 3800;
  if (/playwright|browser|chrome|puppeteer/.test(id)) return 3200;
  if (/cloudflare|vercel|aws|docker|kubernetes|k8s/.test(id)) return 2900;
  if (/postgres|supabase|mysql|sqlite|bigquery|database/.test(id)) return 2400;
  return 1600;
}

export const mcptrim: Tool = {
  id: "mcptrim",
  checkName: "mcptrim",
  homepage: "https://github.com/LexKurion/mcptrim",
  matches: (path) => MCP_PATH.test(path),
  check: (file) => {
    const parsed = parseJson(file.text);
    if (!isObject(parsed)) return null;
    const root = (isObject(parsed.mcpServers) && parsed.mcpServers) || (isObject(parsed.servers) && parsed.servers);
    if (!root) return null;

    let total = 0;
    let active = 0;
    for (const [name, value] of Object.entries(root)) {
      if (!isObject(value)) continue;
      const tokens = estimateServerTokens(name, value);
      if (tokens > 0) active++;
      total += tokens;
    }

    if (total <= BUDGET_TOKENS) return [];
    const findings: Finding[] = [
      {
        line: lineOf(file.text, isObject(parsed.mcpServers) ? '"mcpServers"' : '"servers"'),
        severity: "warning",
        title: "MCP_TOKEN_BUDGET_HIGH",
        message: `Estimated startup context overhead is ~${total.toLocaleString("en-US")} tokens across ${active} active MCP server(s) (recommended budget: ${BUDGET_TOKENS.toLocaleString("en-US")}). Disable unused servers or run mcptrim audit.`,
      },
    ];
    return findings;
  },
};
