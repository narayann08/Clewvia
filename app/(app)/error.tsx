"use client";

import { FailedPage } from "@/components/site/failed-page";
import { PAGE } from "@/components/ui/page";

// The dashboard or a map that couldn't be put together, under the app's own bar.
export default function Failed(props: { error: unknown; retry: () => void }) {
  return (
    <main className={`${PAGE} overflow-y-auto`}>
      <div className="mx-auto max-w-[1080px] px-6 pt-24 pb-12 max-md:px-4 max-md:pt-10">
        <FailedPage {...props} />
      </div>
    </main>
  );
}
