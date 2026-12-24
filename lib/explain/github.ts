import { createHash } from "node:crypto";
import { ReadableError } from "../ai/failure";
import type { RepositoryName } from "../repository-address";

// What explaining something reads from GitHub: one file's source at a commit,
// and whether the repository is still where the analysis left it. Public
// repositories, anonymously, like the archive.

const SOURCE_TIMEOUT = 15_000;
/** For the whole staleness check. It's a side question, so it never holds an answer up for long. */
const CHECK_TIMEOUT = 5_000;

/** The file's bytes at a commit, or null when that commit has no such file. */
export async function readSource(
  { owner, name }: RepositoryName,
  commit: string,
  path: string,
  signal = AbortSignal.timeout(SOURCE_TIMEOUT),
): Promise<Uint8Array | null> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`https://raw.githubusercontent.com/${owner}/${name}/${commit}/${encoded}`, {
    cache: "no-store",
    signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new ReadableError(`GitHub answered ${response.status} when asked for ${path}`);
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * The commit the default branch is at now. Asked the way `git fetch` asks,
 * because the REST API allows an anonymous caller 60 requests an hour. HEAD is
 * the first thing listed, so the rest of a long list of branches isn't read.
 */
async function readHead({ owner, name }: RepositoryName, signal: AbortSignal): Promise<string> {
  const response = await fetch(`https://github.com/${owner}/${name}.git/info/refs?service=git-upload-pack`, {
    cache: "no-store",
    signal,
  });
  if (!response.ok || response.body === null) {
    throw new ReadableError(`GitHub answered ${response.status} when asked for the latest commit`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (text.length < 4096) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      const head = /([0-9a-f]{40}) HEAD\0/.exec(text)?.[1];
      if (head !== undefined) return head;
    }
  } finally {
    await reader.cancel();
  }
  throw new ReadableError("GitHub didn't say which commit is the latest");
}

/** How what was analysed compares with the repository now. */
export type Freshness =
  | { state: "current" }
  /** The repository has newer commits. `file` is what they did to the explained file; null for a folder. */
  | { state: "moved"; head: string; file: "same" | "changed" | "gone" | null }
  | { state: "unknown"; reason: string };

/** Never throws: an explanation is worth showing even when this can't be answered, and it says so. */
export async function checkFreshness(
  repository: RepositoryName,
  commit: string,
  file: { path: string; hash: string } | null,
): Promise<Freshness> {
  const signal = AbortSignal.timeout(CHECK_TIMEOUT);
  try {
    const head = await readHead(repository, signal);
    if (head === commit) return { state: "current" };
    if (file === null) return { state: "moved", head, file: null };

    const now = await readSource(repository, head, file.path, signal);
    if (now === null) return { state: "moved", head, file: "gone" };
    const hash = sha256(now);
    if (hash === file.hash) return { state: "moved", head, file: "same" };
    // An archive can convert line endings or fill in version strings, which
    // this address doesn't do. A file that differs from its stored hash only
    // because of that also differs at the analysed commit, in the same way.
    const then = await readSource(repository, commit, file.path, signal);
    return { state: "moved", head, file: then !== null && sha256(then) === hash ? "same" : "changed" };
  } catch (error) {
    return { state: "unknown", reason: error instanceof ReadableError ? error.message : "GitHub couldn't be reached" };
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
