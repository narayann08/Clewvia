// The two cells of the signed-in frame a page fills. See app/(app)/layout.tsx.

/**
 * The middle of the app's bar: what the page is about, and what can be done
 * with all of it. Under the bar, in a row of its own, until the window is wide
 * enough to hold a repository's name and everything after it.
 */
export const PAGE_BAR = "col-start-2 row-start-1 flex min-w-0 items-center gap-3 border-l border-line my-3 ml-2 mr-4 pl-4 max-xl:col-span-full max-xl:row-start-2 max-xl:m-0 max-xl:border-b max-xl:border-l-0 max-xl:bg-panel max-xl:px-4 max-xl:py-2 max-md:flex-wrap";

/** Everything under the bar. */
export const PAGE = "col-span-full row-start-2 min-h-0 max-xl:row-start-3";
