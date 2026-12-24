import type { ReactNode } from "react";
import { WayIn } from "@/components/site/way-in";

// Here rather than in the page, which runs in the browser, so the frame is
// sent as HTML and only the page's own work waits for Clerk.
export default function OnboardingLayout({ children }: { children: ReactNode }) {
  return <WayIn>{children}</WayIn>;
}
