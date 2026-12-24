import type { Change, ChangeStatus } from "../map/pull-request";
import type { RepositoryName } from "../repository-address";

// Reading a pull request from GitHub's REST API. Unlike the archive, this
// needs a token: an anonymous caller gets 60 requests an hour per address,
// shared with everyone else on it, and a host's address is shared with
// strangers. The token needs no permissions; public repositories only.

/** A reason the person asking should read as it is. */
export class PullRequestError extends Error {
  constructor(
    message: string,
    /** GitHub has no such pull request: an answer, rather than a failure to get one. */
    readonly notFound = false,
  ) {
    super(message);
  }
}

/**
 * A pull request's files past this many aren't read, and the page says how
 * many that leaves out. Three of GitHub's pages; it lists 3,000 at most anyway.
 */
export const MOST_FILES = 300;
const PER_PAGE = 100;
const TIMEOUT = 15_000;

export interface PullRequest {
  number: number;
  title: string;
  /** Empty when it has none. */
  description: string;
  url: string;
  state: "open" | "closed" | "merged";
  /** What it's based on, and its latest commit. */
  baseSha: string;
  headSha: string;
  /** How many files GitHub says it changes. */
  total: number;
  /** The first MOST_FILES of them, in GitHub's order. */
  changes: Change[];
}

/** One file's part of the diff. Null when GitHub doesn't give one: a binary file, or one too big. */
export interface FileDiff {
  path: string;
  patch: string | null;
}

/** Reads what someone pasted: a pull request's address in this repository, or its number. */
export function parsePullRequestInput(input: string, repository: RepositoryName): number | { error: string } {
  const text = input.trim();
  const bare = /^#?(\d{1,9})$/.exec(text)?.[1];
  if (bare !== undefined) return wholeNumber(bare);

  const address = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/]+)\/([^/]+)\/pull\/(\d{1,9})(?:[/?#].*)?$/i.exec(text);
  if (address === null) {
    return { error: "Paste a pull request's number, or its address on github.com." };
  }
  const [, owner = "", name = "", number = ""] = address;
  // GitHub matches names without regard to case.
  if (owner.toLowerCase() !== repository.owner.toLowerCase() || name.toLowerCase() !== repository.name.toLowerCase()) {
    return {
      error: `That pull request is in ${owner}/${name}, and this map is of ${repository.owner}/${repository.name}. Only a pull request in the repository on the map can be shown on it.`,
    };
  }
  return wholeNumber(number);
}

function wholeNumber(digits: string): number | { error: string } {
  const n = Number(digits);
  return n >= 1 ? n : { error: "Pull requests are numbered from 1." };
}

export async function readPullRequest(
  { owner, name }: RepositoryName,
  number: number,
): Promise<{ pullRequest: PullRequest; diffs: FileDiff[] }> {
  const base = `https://api.github.com/repos/${owner}/${name}/pulls/${number}`;
  const pull = await call(base, `#${number}`);

  const pages = Math.min(Math.ceil(num(pull, "changed_files") / PER_PAGE), MOST_FILES / PER_PAGE);
  const listed = await Promise.all(
    Array.from({ length: pages }, (_, i) => call(`${base}/files?per_page=${PER_PAGE}&page=${i + 1}`, `#${number}'s files`)),
  );
  const files = listed.flatMap((page) => {
    if (!Array.isArray(page)) throw new Error("GitHub's list of changed files isn't a list");
    return page;
  });

  const changes: Change[] = [];
  const diffs: FileDiff[] = [];
  for (const file of files.slice(0, MOST_FILES)) {
    const path = str(file, "filename");
    const status = statusOf(str(file, "status"));
    const previous = get(file, "previous_filename");
    changes.push({
      path,
      status,
      previousPath: status === "renamed" && typeof previous === "string" ? previous : null,
    });
    const patch = get(file, "patch");
    diffs.push({ path, patch: typeof patch === "string" ? patch : null });
  }

  const merged = typeof get(pull, "merged_at") === "string";
  const body = get(pull, "body");
  return {
    pullRequest: {
      number,
      title: str(pull, "title"),
      description: typeof body === "string" ? body : "",
      url: str(pull, "html_url"),
      state: merged ? "merged" : str(pull, "state") === "open" ? "open" : "closed",
      baseSha: str(get(pull, "base"), "sha"),
      headSha: str(get(pull, "head"), "sha"),
      total: num(pull, "changed_files"),
      changes,
    },
    diffs,
  };
}

/** GitHub's words for what happened to a file, as the four this app says. */
function statusOf(status: string): ChangeStatus {
  switch (status) {
    case "added":
    case "copied": // A new file, made from another.
      return "added";
    case "removed":
      return "removed";
    case "renamed":
      return "renamed";
    case "modified":
    case "changed":
    case "unchanged":
      return "changed";
    default:
      throw new Error(`GitHub gave a file the status "${status}", which this app doesn't know`);
  }
}

async function call(url: string, what: string): Promise<unknown> {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    // What to do about it is for whoever runs the server, not whoever reads the page.
    console.error(
      "Pull requests need GITHUB_TOKEN: a fine-grained GitHub token with public repositories, read-only. Set it, then restart.",
    );
    throw new PullRequestError("Pull requests can't be read: this server has no GitHub token.");
  }
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "x-github-api-version": "2022-11-28",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch (error) {
    throw new PullRequestError(`Couldn't reach GitHub: ${error instanceof Error ? error.message : String(error)}.`);
  }
  if (response.status === 404) {
    throw new PullRequestError(`GitHub has no pull request ${what.replace(/'s files$/, "")} in this repository.`, true);
  }
  if (response.status === 401) throw new PullRequestError("GitHub turned down this server's token. It may have expired.");
  if (response.status === 403 || response.status === 429) {
    throw new PullRequestError(`GitHub is limiting this server's requests just now (${response.status}). Try again later.`);
  }
  if (!response.ok) throw new PullRequestError(`GitHub answered ${response.status} when asked for ${what}.`);
  return response.json();
}

function get(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

function str(value: unknown, key: string): string {
  const field = get(value, key);
  if (typeof field !== "string") throw new Error(`GitHub's answer has no ${key}`);
  return field;
}

function num(value: unknown, key: string): number {
  const field = get(value, key);
  if (typeof field !== "number") throw new Error(`GitHub's answer has no ${key}`);
  return field;
}
