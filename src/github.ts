import { createHmac, createSign, timingSafeEqual } from "node:crypto";

export const MAX_FILE_BYTES = 1_000_000;

/** Its message never holds file contents, so it is safe to log. */
export class ReviewError extends Error {}

export function isValidSignature(body: Uint8Array, header: string | null, secret: string): boolean {
  if (!secret || !header) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const actual = Buffer.from(header);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function appJwt(appId: string, privateKey: string, now = Math.floor(Date.now() / 1000)): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  // GitHub allows 10 minutes at most, and advises starting 60 seconds back for clock drift.
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 540, iss: appId })}`;
  return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url")}`;
}

export interface Comparison {
  merge_base_commit: { sha: string };
  files?: { filename: string; status: string; previous_filename?: string }[];
}

export interface CheckRun {
  name: string;
  head_sha: string;
  details_url: string;
  status: "completed";
  conclusion: "success" | "neutral" | "failure";
  output: {
    title: string;
    summary: string;
    annotations: {
      path: string;
      start_line: number;
      end_line: number;
      annotation_level: "failure" | "warning";
      title: string;
      message: string;
    }[];
  };
}

export class GitHub {
  readonly #api: string;
  readonly #token: string;

  constructor(api: string, token: string) {
    this.#api = api;
    this.#token = token;
  }

  async #request(path: string, init: { accept?: string; json?: object } = {}): Promise<Response> {
    return fetch(`${this.#api}${path}`, {
      method: init.json ? "POST" : "GET",
      headers: {
        accept: init.accept ?? "application/vnd.github+json",
        authorization: `Bearer ${this.#token}`,
        "user-agent": "lexkurion-app",
        "x-github-api-version": "2022-11-28",
      },
      body: init.json && JSON.stringify(init.json),
    });
  }

  async #json(path: string, json?: object): Promise<unknown> {
    const response = await this.#request(path, { json });
    if (!response.ok) throw new ReviewError(`GitHub answered ${response.status} to ${path}`);
    return response.json();
  }

  /** Call on a client that holds the App's JWT. The token only reaches the one repository. */
  async installationToken(installationId: number, repositoryId: number): Promise<string> {
    const answer = (await this.#json(`/app/installations/${installationId}/access_tokens`, {
      repository_ids: [repositoryId],
      permissions: { checks: "write", contents: "read" },
    })) as { token: string };
    return answer.token;
  }

  /** The files between the merge base and the head, 300 at most. */
  async compare(repo: string, base: string, head: string): Promise<Comparison> {
    return (await this.#json(`/repos/${repo}/compare/${base}...${head}?per_page=1`)) as Comparison;
  }

  async readFile(repo: string, path: string, ref: string): Promise<string | undefined> {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const response = await this.#request(`/repos/${repo}/contents/${encoded}?ref=${ref}`, {
      accept: "application/vnd.github.raw+json",
    });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new ReviewError(`GitHub answered ${response.status} for a file`);
    if (Number(response.headers.get("content-length")) > MAX_FILE_BYTES) throw new ReviewError("File too large");
    const text = await response.text();
    if (text.length > MAX_FILE_BYTES) throw new ReviewError("File too large");
    return text;
  }

  async createCheckRun(repo: string, run: CheckRun): Promise<void> {
    await this.#json(`/repos/${repo}/check-runs`, run);
  }
}
