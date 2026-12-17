import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { ThemeControl } from "@/components/theme";

// The frame every signed-in page renders inside: one bar, and the rest of the
// viewport for the page. It's a grid, and a page's own pieces are its cells: a
// page may fill the middle of the bar (PAGE_BAR) and always fills what's under
// it (PAGE). So the map's name and tabs sit in this bar rather than in two more
// of their own, and the map gets the height.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid h-dvh grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[3.25rem_minmax(0,1fr)] max-md:grid-rows-[3.25rem_auto_minmax(0,1fr)]">
      <header className="col-span-full row-start-1 grid grid-cols-subgrid items-center border-b border-line bg-panel">
        <div className="flex min-w-0 items-center gap-3 pl-4">
          <Link href="/" title="All analyses" className="rounded-md">
            <Logo />
          </Link>
          <OrganizationSwitcher
            hidePersonal
            afterSelectOrganizationUrl="/"
            afterCreateOrganizationUrl="/"
            afterLeaveOrganizationUrl="/"
          />
        </div>
        <div className="col-start-3 flex items-center gap-4 pr-4 max-md:gap-3">
          <ThemeControl />
          <UserButton />
        </div>
      </header>
      {children}
    </div>
  );
}
