import Link from "next/link";
import { OUTLINED } from "@/components/ui/button";

// What an address with nothing at it says, inside the app's frame and outside
// it. An analysis the person asking can't see gets the same words: told apart,
// it would say that the analysis exists.
export function NoPage() {
  return (
    <>
      <h1 className="text-2xl leading-8 font-semibold">There&apos;s no page here</h1>
      <p className="max-w-[60ch] pt-2 leading-6 text-ink-muted">
        The address may be mistyped, or it may be an analysis that was deleted or belongs to another workspace.
      </p>
      <div className="flex gap-3 pt-6">
        <Link href="/" className={OUTLINED}>
          Go to Clewvia
        </Link>
        <Link href="/demo" className={OUTLINED}>
          Open a demo
        </Link>
      </div>
    </>
  );
}
