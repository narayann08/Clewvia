/**
 * The shortest trailing run of path segments that no other path in the list
 * also ends with. Pass everything that's on screen together, so a label is
 * unique among what someone can actually see.
 *
 * Folders and files go in separate calls: a folder label is drawn with a
 * trailing slash, so it can never read the same as a file's.
 */
export function shortestUniqueLabels(paths: readonly string[]): Map<string, string> {
  const segments = new Map(paths.map((p) => [p, p.split("/")]));
  const taken = new Map(paths.map((p) => [p, 1]));
  const label = (p: string) => (segments.get(p) ?? []).slice(-(taken.get(p) ?? 1)).join("/");

  // Every colliding path takes one more segment until nothing collides. A path
  // that has run out of segments stays put while the longer ones move past it.
  for (;;) {
    const byLabel = new Map<string, string[]>();
    for (const p of paths) byLabel.set(label(p), [...(byLabel.get(label(p)) ?? []), p]);
    let grew = false;
    for (const clash of byLabel.values()) {
      if (clash.length < 2) continue;
      for (const p of clash) {
        const n = taken.get(p) ?? 1;
        if (n < (segments.get(p)?.length ?? 0)) {
          taken.set(p, n + 1);
          grew = true;
        }
      }
    }
    if (!grew) return new Map(paths.map((p) => [p, label(p)]));
  }
}
