// The README's Numbers, copied as printed. Every figure came out of one run of
// `pnpm timing` or an eval, so when the README's tables change, these change
// with them, and nothing here is rounded or kept from an older run.

/** One pinned repository: what the parser found, and the median of 5 parses. */
export const PARSED = [
  { repository: "hagopj13/node-express-boilerplate", adapter: "Express", files: 50, inside: 108, followed: 108, seconds: 0.15 },
  { repository: "sahat/hackathon-starter", adapter: "Express", files: 57, inside: 63, followed: 62, seconds: 0.3 },
  { repository: "parse-community/parse-server", adapter: "Express", files: 379, inside: 1178, followed: 600, seconds: 2.51 },
  { repository: "brocoders/nestjs-boilerplate", adapter: "NestJS", files: 173, inside: 429, followed: 429, seconds: 0.36 },
  { repository: "shadcn-ui/taxonomy", adapter: "Next.js", files: 131, inside: 283, followed: 276, seconds: 0.25 },
  { repository: "pmndrs/zustand", adapter: "React", files: 52, inside: 90, followed: 89, seconds: 0.21 },
  { repository: "bluesky-social/social-app", adapter: "React", files: 2509, inside: 14365, followed: 13600, seconds: 9.22 },
] as const;

/** The machine the times came from, since they depend on it. */
export const MACHINE = "an Intel Core i3-1220P laptop";

/** Each eval run once, on the models the app uses. One didn't finish, and says so. */
export const EVALS = [
  { name: "Roles from conventions", result: "66 of 69", note: "files given their framework convention's role, across 5 repositories" },
  { name: "Invented paths", result: "9 of 9", note: "explanations name no file the model wasn't shown" },
  { name: "Ask's answers", result: "6 of 7", note: "pass; it hedged on where payments are handled" },
  { name: "Explanation prompt", result: "No result", note: "didn't finish: the model took over 60 seconds on one explanation" },
] as const;
