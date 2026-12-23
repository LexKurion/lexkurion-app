export interface Finding {
  line: number;
  severity: "error" | "warning";
  title: string;
  message: string;
}

export interface ChangedFile {
  path: string;
  /** The file as the pull request leaves it. */
  text: string;
  /** The file before the pull request, or undefined when it is new. */
  before(): Promise<string | undefined>;
  /** Another file of the repository, as the pull request leaves it. */
  read(path: string): Promise<string | undefined>;
}

export interface Tool {
  /** Name used in .github/lexkurion.json. */
  id: string;
  /** Name of the check shown on the pull request. */
  checkName: string;
  homepage: string;
  matches(path: string): boolean;
  /** Return null when the file turns out not to belong to this tool. */
  check(file: ChangedFile): Finding[] | null | Promise<Finding[] | null>;
}

/** Parsed JSON, or undefined. The parser's own message can quote the file, and so a secret. */
export function parseJson(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export const INVALID_JSON: Finding = {
  line: 1,
  severity: "error",
  title: "Invalid JSON",
  message: "The file is not valid JSON, so it was not checked.",
};

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** 1-based line of the first occurrence, or 1. */
export function lineOf(text: string, needle: string): number {
  const at = text.indexOf(needle);
  return at === -1 ? 1 : text.slice(0, at).split("\n").length;
}
