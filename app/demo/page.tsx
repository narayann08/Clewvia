import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/site/footer";
import { COLUMN, SiteHeader } from "@/components/site/header";
import { createVisitorClient } from "@/lib/data/database";

// The demo's maps, for anybody. Read as a visitor even when someone is signed
// in, so it's the same list for everyone: the demo workspace's, which is all
// the policies show a visitor. Which workspace that is, the database decides.

export const metadata: Metadata = {
  title: "Demo",
  description: "Maps of real repositories, read by Clewvia's parser, to open without an account.",
};

const MOST_LISTED = 20;

// Per request, like the dashboard: the list is the page, and a demo map added
// or re-run shows at once.
export const instant = false;

export default async function DemoPage() {
  const { data, error } = await createVisitorClient()
    .from("analyses")
    .select("id, commit_sha, finished_at, project:projects(owner, name)")
    // Only what has a map: a visitor can't watch a run.
    .eq("status", "complete")
    .order("finished_at", { ascending: false })
    .limit(MOST_LISTED);
  if (error) throw new Error(`Listing the demo's maps failed: ${error.message}`);

  return (
    <>
      <SiteHeader />
      <main className={`${COLUMN} max-w-[760px] py-16`}>
        <h1 className="text-2xl leading-8 font-semibold">Demo</h1>
        <p className="max-w-[60ch] pt-2 leading-6 text-ink-muted">
          Real repositories, mapped by the parser. Open the map, the details and the routes, and read the explanations
          already written. Explaining something new and asking questions need an account.
        </p>
        {data.length === 0 ? (
          <p className="pt-8 leading-6 text-ink-muted">There are no demo maps to show yet.</p>
        ) : (
          <ul className="mt-8 divide-y divide-line border-y border-line">
            {data.map((analysis) => (
              <li key={analysis.id}>
                <Link
                  href={`/analyses/${analysis.id}`}
                  className="flex items-baseline justify-between gap-4 px-1 py-3 hover:bg-raised"
                >
                  <span className="min-w-0 font-mono text-[13px] font-medium wrap-break-word">
                    {analysis.project.owner}/<wbr />
                    {analysis.project.name}
                  </span>
                  {analysis.commit_sha !== null && (
                    <span className="shrink-0 font-mono text-[12px] text-ink-muted">{analysis.commit_sha.slice(0, 7)}</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
