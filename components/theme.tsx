"use client";

import { useLayoutEffect } from "react";
import { MoonIcon, SunIcon } from "./icons";

// The theme lives on the root element as data-theme = light | dark.
// globals.css keys every colour token off that attribute. It starts dark, the
// way a tool someone stares at for an hour should, and the button stores the
// other choice.

const THEMES = ["light", "dark"] as const;
type Theme = (typeof THEMES)[number];

const STORAGE_KEY = "theme";

function isTheme(value: unknown): value is Theme {
  return THEMES.some((theme) => theme === value);
}

function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isTheme(value) ? value : "dark";
  } catch {
    return "dark";
  }
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

// Runs while the browser parses <head>, before first paint, so a stored
// choice is in place before anything is drawn.
const SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(STORAGE_KEY)});if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}})()`;

export function ThemeScript() {
  // In development, Strict Mode's remount resets <html> to its JSX attributes,
  // wiping what the script set. Re-apply before paint; a no-op in production.
  useLayoutEffect(() => applyTheme(storedTheme()), []);

  // The script only needs to run in the server-rendered HTML. On the client it
  // is rendered inert so React doesn't warn about a script tag.
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: SCRIPT }}
    />
  );
}

function isDark(): boolean {
  return document.documentElement.dataset.theme !== "light";
}

function setTheme(theme: Theme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage unavailable: the choice still applies, it just won't survive a reload.
  }
  applyTheme(theme);
}

/** Switches the theme, the new one growing from the button until it covers the screen. */
function switchFrom(button: HTMLButtonElement) {
  const next: Theme = isDark() ? "light" : "dark";
  // An older browser, or someone who has asked for less motion, gets a plain switch.
  if (!("startViewTransition" in document) || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    setTheme(next);
    return;
  }

  const box = button.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  // As far as the corner furthest away.
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));

  document.startViewTransition(() => setTheme(next)).ready.then(
    () => {
      document.documentElement.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
        { duration: 650, easing: "cubic-bezier(0.65, 0, 0.35, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    },
    // Cut short by another press or a hidden tab. The theme has changed either way.
    () => {},
  );
}

// Which icon shows is decided in CSS from the root attribute, so it's already
// right on first paint instead of switching after hydration. Bare, it has no
// box of its own, for the site's header, where the links beside it have none.
export function ThemeControl({ bare = false }: { bare?: boolean }) {
  return (
    <button
      type="button"
      aria-label="Switch between light and dark"
      title="Switch between light and dark"
      onClick={(event) => switchFrom(event.currentTarget)}
      className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${
        bare ? "text-ink-muted hover:text-ink" : "border border-line bg-panel hover:bg-raised"
      }`}
    >
      <span className="dark:hidden">
        <MoonIcon />
      </span>
      <span className="hidden dark:block">
        <SunIcon />
      </span>
    </button>
  );
}
