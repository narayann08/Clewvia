"use client";

import { FailedPage } from "@/components/site/failed-page";
import { Logo } from "@/components/ui/logo";
import { COLUMN } from "@/components/site/header";

// Any page outside the app's frame that couldn't be put together, or the frame itself.
export default function Failed(props: { error: unknown; retry: () => void }) {
  return (
    <main className={`${COLUMN} pt-5`}>
      <Logo />
      <div className="pt-24">
        <FailedPage {...props} />
      </div>
    </main>
  );
}
