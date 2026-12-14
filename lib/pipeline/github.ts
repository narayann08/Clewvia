import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

// Where a repository comes from: its address on GitHub, and the archive of
// its default branch. Public repositories only, fetched anonymously: no
// token is asked for, sent or kept.

export interface RepositoryName {
  owner: string;
  name: string;
}

// GitHub's own rules. An owner is letters, digits and single hyphens, up to 39
// characters; a repository name is letters, digits, '.', '-' and '_'.
const OWNER = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const NAME = /^[\w.-]{1,100}$/;

/**
 * Reads github.com/owner/name out of what someone pasted, with or without the
 * scheme, a trailing slash or .git. GitHub matches names without regard to
 * case, so both come back in lower case: two spellings are one repository.
 */
export function parseRepositoryAddress(input: string): RepositoryName | { error: string } {
  const text = input
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");
  if (text === "") return { error: "Paste a repository's address, such as github.com/owner/name." };
  if (!/^github\.com\//i.test(text)) return { error: "Only repositories on github.com can be analysed." };

  const [owner = "", rawName = "", ...rest] = text.slice("github.com/".length).split("/");
  const name = rawName.replace(/\.git$/i, "");
  if (rest.length > 0) {
    return { error: `That's a page inside a repository. Paste the repository's own address, github.com/${owner}/${name}.` };
  }
  if (!OWNER.test(owner) || !NAME.test(name) || name === "." || name === "..") {
    return { error: "That isn't a repository address. It should look like github.com/owner/name." };
  }
  return { owner: owner.toLowerCase(), name: name.toLowerCase() };
}

// A repository too big for these limits is a limit stated, not worked around:
// there is no queue or worker here to hand a large one to.
const MAX_DOWNLOAD = 200 * 1024 * 1024;
const MAX_UNPACKED = 1024 * 1024 * 1024;
const DOWNLOAD_TIMEOUT = 5 * 60 * 1000;

/** A failure the person who started the run should read as it is. */
export class FetchError extends Error {}

/** Downloads the archive of a commit, or of the default branch, and writes it, unpacked, to tarPath. */
export async function downloadArchive(
  { owner, name }: RepositoryName,
  tarPath: string,
  ref = "HEAD",
): Promise<{ bytes: number }> {
  // HEAD is the default branch, whatever it's called. The commit it resolved
  // to is read from the archive itself, so what's recorded is what was read.
  const url = `https://codeload.github.com/${owner}/${name}/tar.gz/${ref}`;
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT) });
  } catch (error) {
    throw new FetchError(`Couldn't reach GitHub: ${error instanceof Error ? error.message : String(error)}.`);
  }
  if (response.status === 404) {
    throw new FetchError(
      `GitHub has no public repository at github.com/${owner}/${name}. It may not exist, or it may be private.`,
    );
  }
  if (!response.ok || response.body === null) {
    throw new FetchError(`GitHub answered ${response.status} ${response.statusText} when asked for the archive.`);
  }

  let downloaded = 0;
  let unpacked = 0;
  try {
    await pipeline(
      bytesOf(response.body),
      limit(MAX_DOWNLOAD, (n) => (downloaded += n), "download"),
      createGunzip(),
      limit(MAX_UNPACKED, (n) => (unpacked += n), "unpacked archive"),
      createWriteStream(tarPath),
    );
  } catch (error) {
    if (error instanceof FetchError) throw error;
    throw new FetchError(`Downloading the archive failed: ${error instanceof Error ? error.message : String(error)}.`);
  }
  return { bytes: downloaded };
}

async function* bytesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    yield value;
  }
}

function limit(max: number, add: (n: number) => number, what: string) {
  return async function* (source: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
    for await (const chunk of source) {
      if (add(chunk.length) > max) {
        throw new FetchError(`The ${what} is over the ${max / 1024 / 1024} MiB limit, so this repository can't be analysed.`);
      }
      yield chunk;
    }
  };
}
