import { ReviewError, type CheckRun, type GitHub } from "./github.ts";
import { isObject, parseJson, type Finding, type Tool } from "./tool.ts";

export const SETTINGS_PATH = ".github/lexkurion.json";

/** Cloudflare's free plan allows 50 requests per event. */
const MAX_REQUESTS = 50;
/** GitHub accepts 50 annotations per request. */
export const MAX_ANNOTATIONS = 50;
/** GitHub's comparison lists 300 files at most. */
const MAX_COMPARED_FILES = 300;

export interface PullRequest {
  repo: string;
  baseSha: string;
  headSha: string;
}

type LocatedFinding = Finding & { path: string };

interface ToolResult {
  tool: Tool;
  checked: number;
  /** Files this tool should have checked but could not. */
  unchecked: string[];
  findings: LocatedFinding[];
}

/** What may be logged. The message of an unexpected error could quote a file. */
export function describe(error: unknown): string {
  if (error instanceof ReviewError) return error.message;
  return error instanceof Error ? error.name : "unknown error";
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function toCheckRun(result: ToolResult, headSha: string, notes: string[]): CheckRun {
  const { tool, checked, unchecked } = result;
  const findings = result.findings.toSorted((a, b) => Number(b.severity === "error") - Number(a.severity === "error"));
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.length - errors;

  const parts = [];
  if (errors > 0) parts.push(plural(errors, "error"));
  if (warnings > 0) parts.push(plural(warnings, "warning"));
  if (unchecked.length > 0) parts.push(`${plural(unchecked.length, "file")} not checked`);

  const summary = [`Checked ${plural(checked, "changed file")} with [${tool.id}](${tool.homepage}).`, ...notes];
  if (unchecked.length > 0) {
    const names = unchecked.slice(0, 20).map((path) => `- \`${path.replaceAll("`", "'")}\``);
    if (unchecked.length > names.length) names.push(`- and ${unchecked.length - names.length} more`);
    summary.push(`These files could not be checked:\n${names.join("\n")}`);
  }
  if (findings.length > MAX_ANNOTATIONS) summary.push(`Only the first ${MAX_ANNOTATIONS} findings are shown.`);

  return {
    name: tool.checkName,
    head_sha: headSha,
    details_url: tool.homepage,
    status: "completed",
    // Never green when something was left out.
    conclusion: errors > 0 ? "failure" : parts.length > 0 || notes.length > 0 ? "neutral" : "success",
    output: {
      title: parts.join(", ") || "No problems found",
      summary: summary.join("\n\n"),
      annotations: findings.slice(0, MAX_ANNOTATIONS).map((f) => ({
        path: f.path,
        start_line: f.line,
        end_line: f.line,
        annotation_level: f.severity === "error" ? "failure" : "warning",
        title: f.title.slice(0, 250),
        message: f.message.slice(0, 4000),
      })),
    },
  };
}

/** Run every tool that has something to check, and report each one as its own check. */
export async function reviewPullRequest(github: GitHub, pr: PullRequest, tools: readonly Tool[]): Promise<void> {
  const comparison = await github.compare(pr.repo, pr.baseSha, pr.headSha);
  const files = (comparison.files ?? []).filter((file) => file.status !== "removed");
  if (!files.some((file) => tools.some((tool) => tool.matches(file.filename)))) return;

  // Keep room for the token, the comparison and one check per tool.
  const maxReads = MAX_REQUESTS - 2 - tools.length;
  const cache = new Map<string, Promise<string | undefined>>();
  const read = (path: string, ref: string): Promise<string | undefined> => {
    const key = `${ref}:${path}`;
    let content = cache.get(key);
    if (!content) {
      if (cache.size >= maxReads) return Promise.reject(new ReviewError("Too many files in one pull request"));
      content = github.readFile(pr.repo, path, ref);
      cache.set(key, content);
    }
    return content;
  };

  // Read from the base branch, so that a pull request cannot switch off its own checks.
  const notes: string[] = [];
  const settingsText = await read(SETTINGS_PATH, pr.baseSha);
  const settings = parseJson(settingsText);
  if (settingsText !== undefined && !isObject(settings)) {
    notes.push(`\`${SETTINGS_PATH}\` is not a valid JSON object, so it was ignored.`);
  }
  if (comparison.files && comparison.files.length >= MAX_COMPARED_FILES) {
    notes.push(`GitHub lists only the first ${MAX_COMPARED_FILES} changed files, so later ones were not checked.`);
  }
  const switches = isObject(settings) && isObject(settings.tools) ? settings.tools : {};

  const reports = tools
    .filter((tool) => switches[tool.id] !== false)
    .map(async (tool) => {
      const result: ToolResult = { tool, checked: 0, unchecked: [], findings: [] };
      for (const file of files.filter((f) => tool.matches(f.filename))) {
        const path = file.filename;
        try {
          const text = await read(path, pr.headSha);
          if (text === undefined) throw new ReviewError("GitHub did not find the file");
          const findings = await tool.check({
            path,
            text,
            before: async () =>
              file.status === "added"
                ? undefined
                : read(file.previous_filename ?? path, comparison.merge_base_commit.sha),
            read: (other) => read(other, pr.headSha),
          });
          if (findings === null) continue;
          result.checked += 1;
          result.findings.push(...findings.map((finding) => ({ ...finding, path })));
        } catch (error) {
          console.error(`${tool.id}: a file was not checked: ${describe(error)}`);
          result.unchecked.push(path);
        }
      }
      if (result.checked === 0 && result.unchecked.length === 0) return;
      await github.createCheckRun(pr.repo, toCheckRun(result, pr.headSha, notes));
    });

  // One tool failing to report must not stop the others.
  const failed = (await Promise.allSettled(reports)).filter((report) => report.status === "rejected");
  if (failed.length > 0) throw new ReviewError(failed.map((f) => describe(f.reason)).join("; "));
}
