"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";

// The theme lives on the root element as data-theme = system | light | dark.
// globals.css keys every colour token off that attribute. The forced choices
// are stored in localStorage; "system" is the absence of a stored choice.

const THEMES = ["system", "light", "dark"] as const;
type Theme = (typeof THEMES)[number];

const STORAGE_KEY = "theme";

function isTheme(value: unknown): value is Theme {
  return THEMES.some((theme) => theme === value);
}

function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isTheme(value) ? value : "system";
  } catch {
    return "system";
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

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function currentTheme(): Theme {
  const value = document.documentElement.dataset.theme;
  return isTheme(value) ? value : "system";
}

function setTheme(theme: Theme) {
  try {
    if (theme === "system") localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage unavailable: the choice still applies, it just won't survive a reload.
  }
  applyTheme(theme);
  listeners.forEach((listener) => listener());
}

// The highlighted option is styled from the root attribute rather than React
// state, so it is already right on first paint instead of switching after
// hydration. React state only drives aria-pressed.
const OPTIONS: { value: Theme; label: string; selected: string }[] = [
  {
    value: "system",
    label: "System",
    selected: "in-data-[theme=system]:bg-raised in-data-[theme=system]:text-ink",
  },
  {
    value: "light",
    label: "Light",
    selected: "in-data-[theme=light]:bg-raised in-data-[theme=light]:text-ink",
  },
  {
    value: "dark",
    label: "Dark",
    selected: "in-data-[theme=dark]:bg-raised in-data-[theme=dark]:text-ink",
  },
];

export function ThemeControl() {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => "system");

  return (
    <div role="group" aria-label="Theme" className="flex h-6 items-center rounded border border-line p-px">
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={theme === option.value}
          onClick={() => setTheme(option.value)}
          className={`h-full rounded-sm px-1.5 text-[11px] text-ink-muted hover:text-ink ${option.selected}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
