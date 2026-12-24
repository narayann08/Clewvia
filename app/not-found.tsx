import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { NoPage } from "@/components/site/no-page";
import { COLUMN } from "@/components/site/header";

// Any address with nothing at it. Next sends this file along with every page,
// so nothing in it runs in the browser.

export const metadata: Metadata = { title: "No such page" };

export default function NotFound() {
  return (
    <main className={`${COLUMN} pt-5`}>
      <Link href="/" className="inline-block rounded-md">
        <Logo />
      </Link>
      <div className="pt-24">
        <NoPage />
      </div>
    </main>
  );
}
