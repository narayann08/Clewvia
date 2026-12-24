"use client";

import { useId, useRef, useState, useTransition } from "react";
import { removeAnalysis } from "@/app/(app)/actions";
import { DANGER, OUTLINED } from "@/components/ui/button";
import { DeleteIcon } from "@/components/ui/icons";

// Deletes one repository from the workspace, once it's been said what goes
// with it. The browser's own dialog: it holds the keyboard, closes on Escape
// and gives the focus back.
export function DeleteAnalysis({
  analysisId,
  repository,
  running,
  onDeleted,
}: {
  analysisId: string;
  /** owner/name. */
  repository: string;
  running: boolean;
  onDeleted(): void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const confirm = () =>
    start(async () => {
      const failure = await removeAnalysis(analysisId).catch(
        // Thrown, it's the request that failed rather than the deleting.
        () => ({ error: "That didn't reach Clewvia. Check your connection and try again." }),
      );
      // The rows without this one arrive with the answer.
      if (failure === null) onDeleted();
      else setError(failure.error);
    });

  return (
    <>
      <button
        type="button"
        aria-label={`Delete ${repository}`}
        title="Delete"
        onClick={() => {
          setError(null);
          dialog.current?.showModal();
        }}
        className="flex size-8 items-center justify-center rounded-lg text-ink-muted hover:bg-raised hover:text-ink"
      >
        <DeleteIcon />
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-what`}
        // While it's being deleted there's nothing left to cancel.
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
        className="m-auto w-[26rem] max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-panel p-5 text-left text-[13px] leading-5 whitespace-normal text-ink shadow-window backdrop:bg-black/50"
      >
        <h2 id={`${id}-title`} className="text-[15px] font-semibold wrap-anywhere">
          Delete {repository}?
        </h2>
        <p id={`${id}-what`} className="pt-2 text-ink-muted">
          Its map and everyone&apos;s Ask conversations about it are deleted for the whole workspace, and can&apos;t be
          brought back.{running && " The run that's going stops."} You can still analyse the repository again.
        </p>
        {error !== null && (
          <p role="alert" className="pt-3 text-fail">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-5">
          <button type="button" autoFocus disabled={pending} onClick={() => dialog.current?.close()} className={OUTLINED}>
            Cancel
          </button>
          <button type="button" disabled={pending} onClick={confirm} className={DANGER}>
            {pending ? "Deleting…" : "Delete"}
          </button>
        </div>
      </dialog>
    </>
  );
}
