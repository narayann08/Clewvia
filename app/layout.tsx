import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { JetBrains_Mono, National_Park } from "next/font/google";
import { ThemeScript } from "@/components/ui/theme";
import "./globals.css";

// Next has no measurements for this one to shape a stand-in from, and warns on
// every build unless told not to look.
const nationalPark = National_Park({
  variable: "--font-national-park",
  subsets: ["latin"],
  adjustFontFallback: false,
});

// For every path. The map sizes its boxes from this one's fixed advance.
const jetBrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

// opengraph-image.png beside this file is the picture a shared link shows. Its
// address is made from the site's own, which Vercel gives the build.
export const metadata: Metadata = {
  title: { default: "Clewvia", template: "%s · Clewvia" },
  description: "A dependency map of a public GitHub repository.",
  openGraph: { siteName: "Clewvia", type: "website" },
  twitter: { card: "summary_large_image" },
};

// Clerk's components take the same tokens as the rest of the app, so the
// sign-in screen and the org and user menus follow the theme with no
// separate light and dark configuration.
const clerkAppearance = {
  // Links under the sign-in and sign-up cards.
  options: { privacyPageUrl: "/privacy", termsPageUrl: "/terms" },
  variables: {
    colorPrimary: "var(--color-accent)",
    colorPrimaryForeground: "var(--color-on-accent)",
    colorBackground: "var(--color-panel)",
    colorForeground: "var(--color-ink)",
    colorMutedForeground: "var(--color-ink-muted)",
    // Clerk's borders are about a tenth of this. Giving it our hairline grey as
    // colorBorder makes them too faint to see.
    colorNeutral: "var(--color-ink)",
    colorInput: "var(--color-canvas)",
    colorInputForeground: "var(--color-ink)",
    fontFamily: "var(--font-national-park)",
    fontSize: "14px",
    borderRadius: "8px",
  },
  elements: {
    // Flat, like every other button here.
    formButtonPrimary: { boxShadow: "none", "&::after": { display: "none" } },
    // The organization's name is enough in the bar. With no picture set, Clerk
    // fills the space beside it with a gradient of its own.
    organizationPreviewAvatarContainer__organizationSwitcherTrigger: { display: "none" },
  },
};

const WHY_SIGN_IN = "To analyse a repository and keep its map";

const clerkWording = {
  signIn: { start: { subtitle: WHY_SIGN_IN, subtitleCombined: WHY_SIGN_IN } },
  signUp: { start: { subtitle: WHY_SIGN_IN, subtitleCombined: WHY_SIGN_IN } },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-theme is rewritten by ThemeScript before paint when a choice is
    // stored, hence suppressHydrationWarning on this element only.
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`${nationalPark.variable} ${jetBrainsMono.variable} h-full antialiased`}
    >
      <head>
        <ThemeScript />
      </head>
      <body className="min-h-full bg-canvas font-sans text-sm text-ink">
        <ClerkProvider appearance={clerkAppearance} localization={clerkWording}>
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}
