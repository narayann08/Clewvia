import type { ReactNode } from "react";
import { COLUMN, SiteFooter, SiteHeader } from "@/components/site";

// Who runs Clewvia and how to reach them, in one place, for both legal pages.

export const OPERATOR = "Naransing Darabr";
export const CONTACT = "clewvia@narayann.me";
/** The day the current wording was written. Change it with the wording. */
export const UPDATED = "17 December 2026";

export function Mail() {
  return (
    <a href={`mailto:${CONTACT}`} className="font-medium text-accent underline decoration-line underline-offset-2 hover:decoration-accent">
      {CONTACT}
    </a>
  );
}

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

/** A legal page: what it is, a contents list, then its sections numbered in that order. */
export function LegalPage({ title, sections }: { title: string; sections: LegalSection[] }) {
  return (
    <>
      <SiteHeader />
      <main className={`${COLUMN} py-16 md:py-24`}>
        <article className="mx-auto max-w-[68ch]">
          <h1 className="text-[clamp(2rem,1.5rem+2vw,2.75rem)] leading-[1.1] font-semibold tracking-[-0.02em]">{title}</h1>
          <p className="pt-3 text-ink-muted">Last updated {UPDATED}</p>
          <p className="pt-6 text-[15px] leading-7">
            Plain language, for version 1 of Clewvia. It describes what the service does today.
          </p>

          <nav aria-labelledby="contents" className="mt-8 rounded-xl border border-line bg-panel p-5">
            <h2 id="contents" className="pb-3 font-medium">
              Contents
            </h2>
            <ol className="grid gap-x-8 gap-y-1.5 text-[15px] sm:grid-cols-2">
              {sections.map((section, i) => (
                <li key={section.id} className="flex gap-3">
                  <span className="w-5 shrink-0 text-right font-mono text-[13px] leading-6 text-ink-muted">{i + 1}</span>
                  <a href={`#${section.id}`} className="rounded-sm text-ink-muted hover:text-ink">
                    {section.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <div className="text-[15px] leading-7 text-ink-muted [&_li]:pl-1 [&_p+p]:pt-4 [&_strong]:font-medium [&_strong]:text-ink [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5 [&_ul]:marker:text-ink-muted [&_*+ul]:pt-4 [&_ul+p]:pt-4">
            {sections.map((section, i) => (
              <section key={section.id} id={section.id} className="scroll-mt-20 pt-12">
                <h2 className="flex gap-3 pb-3 text-xl leading-7 font-semibold text-ink">
                  <span className="font-mono text-base leading-7 font-normal text-ink-muted">{i + 1}</span>
                  {section.title}
                </h2>
                {section.body}
              </section>
            ))}
          </div>
        </article>
      </main>
      <SiteFooter />
    </>
  );
}
