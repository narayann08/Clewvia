import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import type { RepositoryName } from "../repository-address";
import { extractArchive, type Extracted } from "./archive";
import { ArchiveError } from "./tar";

// Fetching a repository: the archive of its default branch. Public
// repositories only, fetched anonymously: no token is asked for, sent or kept.

// A repository too big for these limits is a limit stated, not worked around:
// there is no queue or worker here to hand a large one to.
const MAX_DOWNLOAD = 200 * 1024 * 1024;
// The host gives a run 500 MB of disk, and files take a little more there than
// their own length. Two large runs on one machine share it, so running out is
// still possible, and said in words below.
const MAX_UNPACKED = 400 * 1024 * 1024;
// Downloading and unpacking. With labelling's two minutes this has to end inside
// the five the host gives a run, or the run is cut off without a word.
const DOWNLOAD_TIMEOUT = 150 * 1000;

/** A failure the person who started the run should read as it is. */
export class FetchError extends Error {}

export interface Downloaded extends Extracted {
  /** What came over the network. */
  bytes: number;
}

/**
 * Downloads a commit of a repository, or its default branch, unpacking it into
 * directory as it arrives. The directory must already exist and be empty.
 */
export async function downloadRepository(
  { owner, name }: RepositoryName,
  directory: string,
  ref = "HEAD",
): Promise<Downloaded> {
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
      `GitHub has no public repository at github.com/${owner}/${name}. It may not exist, be private, or have nothing in it yet.`,
    );
  }
  if (!response.ok || response.body === null) {
    throw new FetchError(`GitHub answered ${response.status} ${response.statusText} when asked for the archive.`);
  }

  let downloaded = 0;
  let unpacked = 0;
  try {
    const extracted = await pipeline(
      bytesOf(response.body),
      limit(MAX_DOWNLOAD, (n) => (downloaded += n), "download"),
      createGunzip(),
      limit(MAX_UNPACKED, (n) => (unpacked += n), "unpacked archive"),
      (archive: AsyncIterable<Uint8Array>) => extractArchive(archive, directory),
    );
    return { ...extracted, bytes: downloaded };
  } catch (error) {
    if (error instanceof FetchError || error instanceof ArchiveError) throw error;
    const code: unknown = error instanceof Error ? Reflect.get(error, "code") : undefined;
    if (code === "ENOSPC") {
      throw new FetchError(
        "There isn't room on the server to unpack this repository right now. It may be too big, or another large one may be running. Try again in a few minutes.",
      );
    }
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new FetchError(
        `Downloading and unpacking this repository took longer than ${DOWNLOAD_TIMEOUT / 1000} seconds, so it was stopped. It may be too big.`,
      );
    }
    // Writing a file failed, which has nothing to do with the download.
    if (error instanceof Error && "path" in error) throw error;
    throw new FetchError(`Downloading the archive failed: ${error instanceof Error ? error.message : String(error)}.`);
  }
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
