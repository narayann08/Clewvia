/**
 * The mark is a clew: the ball of thread that leads someone through a
 * labyrinth, wound once and run out to where it's going. app/icon.svg is the
 * same line for the browser tab.
 */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 text-xl leading-none font-semibold tracking-[-0.01em]">
      <svg
        aria-hidden
        viewBox="2 3 22 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        className="size-6 shrink-0 text-accent"
      >
        <path d="M9 11a2 2 0 0 1 4 0a4 4 0 0 1-8 0a6 6 0 0 1 12 0c0 5 1 8.5 4 8.5" />
        <circle cx="21" cy="19.5" r="1.8" fill="currentColor" stroke="none" />
      </svg>
      clewvia
    </span>
  );
}
