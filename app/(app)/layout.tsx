import Link from "next/link";
import { AccountControls, WorkspaceSwitcher } from "@/components/site/account-controls";
import { Logo } from "@/components/ui/logo";
import { ThemeControl } from "@/components/ui/theme";

// The frame every app page renders inside, signed in or (on a demo map) out:
// one bar, and the rest of the viewport for the page. It's a grid, and a page's own pieces are its cells: a
// page may fill the middle of the bar (PAGE_BAR) and always fills what's under
// it (PAGE). So the map's name and tabs sit in this bar rather than in two more
// of their own, and the map gets the height.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid h-dvh grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[3.25rem_minmax(0,1fr)] max-xl:grid-rows-[3.25rem_auto_minmax(0,1fr)]">
      <header className="col-span-full row-start-1 grid grid-cols-subgrid items-center border-b border-line bg-panel">
        <div className="flex min-w-0 items-center gap-3 pl-4">
          <Link href="/" title="Home" className="shrink-0 rounded-md">
            <Logo />
          </Link>
          <WorkspaceSwitcher />
        </div>
        <div className="col-start-3 flex items-center gap-4 pr-4 max-md:gap-3">
          <ThemeControl />
          <AccountControls />
        </div>
      </header>
      {children}
    </div>
  );
}
