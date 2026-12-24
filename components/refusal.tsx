"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import type { LimitKind, LimitScope, Refusal } from "@/lib/refusal";

// Why something wasn't done, said where it was tried. One wording for every
// place, so a limit reads the same in the pane, the bar and Ask.

const COUNTED: Record<LimitKind, string> = {
  analysis: "analyses",
  explanation: "new explanations",
  question: "questions",
  pull_request: "pull requests",
};

const REACHED: Record<LimitScope, (what: string) => string> = {
  workspace: (what) => `This workspace has used today's ${what}.`,
  person: (what) => `You've used today's ${what}, counting every workspace you're in.`,
  everyone: (what) => `Clewvia has reached today's ${what} across every workspace.`,
};

const LINK = "rounded-sm text-accent underline decoration-line underline-offset-2 hover:decoration-current";

export function RefusalNote({
  refusal,
  doing,
  className = "",
}: {
  refusal: Refusal;
  /** What was tried, to start a sentence: "Explaining something new". */
  doing: string;
  className?: string;
}) {
  if (refusal.reason === "demo") {
    return refusal.signedIn ? (
      <p className={className}>
        This is the demo, which is read only. {doing} works on your own workspace&apos;s maps.{" "}
        <Link href="/" className={LINK}>
          Go to your analyses
        </Link>
      </p>
    ) : (
      <p className={className}>
        {doing} needs an account.{" "}
        <Link href="/sign-up" className={LINK}>
          Sign up
        </Link>{" "}
        to analyse your own repositories.
      </p>
    );
  }
  return (
    <p className={className}>
      {REACHED[refusal.scope](`${refusal.limit} ${COUNTED[refusal.kind]}`)} More from <ResetTime iso={refusal.resetsAt} />.
    </p>
  );
}

const never = () => () => {};

/**
 * In the visitor's own time, which only the browser knows. The server's
 * render, if there is one, says it in UTC rather than guess.
 */
function ResetTime({ iso }: { iso: string }) {
  const text = useSyncExternalStore(
    never,
    () =>
      new Date(iso).toLocaleString(undefined, {
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      }),
    () => `${iso.slice(0, 10)} 00:00 UTC`,
  );
  return <time dateTime={iso}>{text}</time>;
}
