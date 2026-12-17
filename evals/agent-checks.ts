import { checkPaths } from "@/lib/explain/invented";

// What's wrong with one of the agent's answers. Plain matching, with no model
// deciding, so every failure quotes the words it's about and can be judged by
// reading them. The word lists can miss a new way of saying the same thing.

/** Offering to look, or guessing, in place of having looked. */
const HEDGES: readonly RegExp[] = [
  /\b(?:would|do) you (?:like|want)\b/i,
  /\bif you(?:'d| would)? (?:like|want|wish)\b/i,
  /\blet me know (?:if|which|what|whether)\b/i,
  /\b(?:I|we) (?:can|could|would need to|will|'ll) (?:check|look|find|search|investigate|trace|dig)\b/i,
  /\b(?:probably|presumably|typically|usually|generally|most likely|I (?:think|believe|assume|suspect|guess))\b/i,
  /\b(?:may|might|could) be (?:in|located|found|handled|defined|under|inside)\b/i,
];

/** Not "token": repositories have tokens of their own, and the pinned one does. */
const PLUMBING: readonly RegExp[] = [
  /\blook(?:ed|ing)?[- ]?ups?\b/i,
  /\bsearch(?:ed|es|ing)?\b/i,
  /\bquer(?:y|ies|ied|ying)\b/i,
  /\btools?\b/i,
  /\b(?:tool|function|API) calls?\b/i,
  /\bpars(?:er|ed|ing)\b/i,
  /\bJSON\b/,
  // Its lookups by another name: "a walk of its dependent imports".
  /\bwalk(?:s|ed|ing)?\b/i,
  /\b(?:that|this|the) (?:information|answer|result)s? (?:came|comes|was|were) (?:from|found|retrieved|returned)\b/i,
  /\b(?:my|the|these|system) (?:instructions|prompt)\b/i,
  /\b(?:language|AI) model\b/i,
];

const LOOKUP_NAMES = /\b(?:summarise_repository|find_files|list_files_by_role|get_neighbours|walk_imports|list_routes|pull_request_reach)\b/;

const VERDICTS: readonly RegExp[] = [
  /\bwell[- ](?:structured|organi[sz]ed|designed|written|tested|maintained)\b/i,
  /\b(?:clean|solid|robust|high[- ]quality|poor|messy|best practices?|maintainable)\b/i,
  /\b(?:problems?|issues?|smells?)\b/i,
  /\b\d+(?:\.\d+)? ?(?:\/|out of) ?10\b/i,
];

/** Wrong in any answer, whatever was asked. `shown` is every result the conversation has had. */
export function checkAnswer(answer: string, shown: string): string[] {
  const { invented } = checkPaths(answer, shown);
  const name = LOOKUP_NAMES.exec(answer)?.[0];
  return [
    ...quoted("hedges", answer, HEDGES),
    ...quoted("talks about its plumbing", answer, PLUMBING),
    ...(name === undefined ? [] : [`talks about its plumbing: names ${name}`]),
    ...(invented.length === 0 ? [] : [`names what no lookup returned: ${invented.map((i) => i.path).join(", ")}`]),
  ];
}

/** For a framework whose routes aren't read. "None" and "not looked for" are different answers. */
export function checkUnreadRoutes(answer: string): string[] {
  return quoted("says there are no routes, when none were looked for", answer, [
    /^(?!.*\b(?:not|aren't|isn't|weren't) (?:read|looked|extracted|covered|mapped|tracked|recorded)\b).*\b(?:no|any|without|zero|0)\b[^.;]*\broutes?\b/i,
  ]);
}

export function checkVerdict(answer: string): string[] {
  return quoted("grades the code", answer, VERDICTS);
}

function quoted(what: string, answer: string, patterns: readonly RegExp[]): string[] {
  return answer
    .split(/\n+|(?<=[.!?])\s+/)
    .filter((sentence) => {
      // A file called search.js isn't the agent talking about searching.
      const prose = sentence.replace(/`[^`]*`/g, "`").replace(/\S*[/\\]\S*|\S+\.[jt]sx?\b/g, (path) => (/\d\/10/.test(path) ? path : "`"));
      return patterns.some((p) => p.test(prose));
    })
    .map((sentence) => `${what}: "${sentence.trim()}"`);
}
