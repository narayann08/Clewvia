// The buttons, so every one in the app is the same object. The filled one is
// for the single thing a screen is asking for; the rest are outlined.

// Pressed, a button gives a little under the finger: the one movement a click
// makes, so it's felt as taken even before anything answers.
const BUTTON =
  "inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-lg px-3 text-[13px] font-medium whitespace-nowrap motion-safe:active:not-disabled:scale-[0.97]";

export const FILLED = `${BUTTON} bg-accent text-on-accent hover:bg-accent/90 disabled:bg-raised disabled:text-ink-muted`;
export const OUTLINED = `${BUTTON} border border-line bg-panel text-ink hover:bg-raised disabled:bg-transparent disabled:text-ink-muted`;
/** For what can't be undone. */
export const DANGER = `${BUTTON} border border-fail/60 bg-panel text-fail hover:bg-fail/10 disabled:border-line disabled:text-ink-muted`;

// Two or three choices side by side, one of them on: Map or Routes, Details or
// Ask, the theme. A tray, with the one that's on lifted out of it.
export const TRAY = "flex h-8 shrink-0 items-center rounded-lg bg-raised p-0.5";
export const CHOICE = "flex h-7 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium";
export const CHOICE_ON = "bg-panel text-ink shadow-rest";
export const CHOICE_OFF = "text-ink-muted hover:text-ink";
