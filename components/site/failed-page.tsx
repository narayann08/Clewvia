"use client";

import Link from "next/link";
import { useEffect } from "react";
import { OUTLINED } from "@/components/ui/button";

// What a page that couldn't be put together says, inside the app's frame and
// outside it. In production the reason stays in the server's log: the reference
// is what finds it there.
export function FailedPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const reference = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  return (
    <>
      {/* A page that failed may have failed before it had a title. */}
      <title>This page didn&apos;t load · Clewvia</title>
      <h1 className="text-2xl leading-8 font-semibold">This page didn&apos;t load</h1>
      <p className="max-w-[60ch] pt-2 leading-6 text-ink-muted">
        Something went wrong while putting it together. It may work on the next try.
      </p>
      <div className="flex gap-3 pt-6">
        <button type="button" onClick={retry} className={OUTLINED}>
          Try again
        </button>
        <Link href="/" className={OUTLINED}>
          Go to Clewvia
        </Link>
      </div>
      {reference !== null && (
        <p className="pt-6 text-[12px] leading-4 text-ink-muted">
          Reference <span className="font-mono">{reference}</span>
        </p>
      )}
    </>
  );
}
