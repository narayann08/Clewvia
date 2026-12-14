// Whether model calls are traced. Both halves are needed: LangSmith's SDK
// traces on the flag alone, and without a key every trace is refused in the
// background, which from here looks the same as it working.
//
// Optional on purpose, unlike everything in lib/env.ts: untraced calls still
// succeed. The Explanation tab says which it is.
export const tracing =
  process.env.LANGSMITH_TRACING?.trim() === "true" && Boolean(process.env.LANGSMITH_API_KEY?.trim());
