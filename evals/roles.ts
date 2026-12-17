// pnpm eval:roles    how often the model gives a file the role its convention gives it

import { run } from "./setup";
import { labelFiles, type UnnamedFile } from "@/lib/ai/label";
import { MODELS } from "@/lib/ai/client";
import { contentKey } from "@/lib/ai/cache";
import { compareStrings } from "@/lib/map/fold";
import { MODEL_ROLES, type ModelRole } from "@/parser/adapters/taxonomy";
import { labels as cache } from "./cache";
import { parsePinned, type Pinned } from "./repository";

// One or more for every framework the parser knows. Their conventions name
// these files for certain, so the app never asks the model about them.
const REPOSITORIES: readonly Pinned[] = [
  { owner: "hagopj13", name: "node-express-boilerplate", commit: "179ae84efec61b14206d0305d941daed6c6d07f9" },
  { owner: "sahat", name: "hackathon-starter", commit: "3a4549f5e2b68fa19a351747e79dd06fd176aa76" },
  { owner: "brocoders", name: "nestjs-boilerplate", commit: "9620f159eefe38f47747d02ab162852367c5472c" },
  { owner: "shadcn-ui", name: "taxonomy", commit: "298a8857c7128a0d121e7f699dfd729f23b3966d" },
  { owner: "pmndrs", name: "zustand", commit: "e76346b36c1e29e4de747996748fda3b22cda6d9" },
];

/** Of one role in one repository. Without it, one app's components would be most of the score. */
const MOST_PER_ROLE = 10;
const FEWEST_FILES = 30;

interface Case {
  repository: string;
  path: string;
  expected: ModelRole;
  /** Null when it said none of the roles fits. */
  given: ModelRole | null;
}

run(async () => {
  const cases: Case[] = [];
  for (const repository of REPOSITORIES) {
    const { result, textOf } = await parsePinned(repository);
    const name = `${repository.owner}/${repository.name}`;

    const expected = new Map<string, ModelRole>();
    const files: UnnamedFile[] = [];
    for (const role of MODEL_ROLES) {
      const held = result.files
        .filter((f) => f.role === role)
        // An arbitrary order, so a cut isn't whichever folder comes first, but the same one every run.
        .sort((a, b) => compareStrings(contentKey([a.path]), contentKey([b.path])))
        .slice(0, MOST_PER_ROLE);
      for (const file of held) {
        const text = textOf.get(file.path);
        if (text === undefined) throw new Error(`${file.path} was parsed but has no source`);
        expected.set(file.path, role);
        files.push({ path: file.path, hash: file.hash, text });
      }
    }
    // In path order, so which roles come together says nothing about them.
    files.sort((a, b) => compareStrings(a.path, b.path));

    // The app's own classifier. The convention's role isn't among what it's given.
    const { labels, labelling } = await labelFiles(result.adapter, files, cache, async () => false);
    if (labelling.labelled + labelling.declined < labelling.asked) {
      throw new Error(`${name}: not every file was answered, so there's no score. ${labelling.failure ?? ""}. What was answered is kept; run this again to carry on.`);
    }
    const given = new Map(labels.map((l) => [l.path, l.role]));
    for (const [path, role] of expected) cases.push({ repository: name, path, expected: role, given: given.get(path) ?? null });
    console.log(`${name} (${result.adapter}): ${files.length} files`);
  }
  if (cases.length < FEWEST_FILES) throw new Error(`Only ${cases.length} files: too few to score.`);
  report(cases);
});

function report(cases: readonly Case[]): void {
  const right = (some: readonly Case[]) => some.filter((c) => c.given === c.expected).length;
  const score = (some: readonly Case[]) => `${right(some)} of ${some.length}`;

  console.log();
  for (const role of MODEL_ROLES) {
    const held = cases.filter((c) => c.expected === role);
    console.log(`${role.padEnd(12)}${held.length === 0 ? "not tested: no convention names one" : score(held)}`);
  }
  const misses = cases.filter((c) => c.given !== c.expected);
  if (misses.length > 0) console.log("\nMisses. The model's answer, where the convention says otherwise:");
  for (const c of misses) console.log(`  ${c.given ?? "none"}, not ${c.expected}: ${c.repository} ${c.path}`);

  console.log(`\nRole accuracy, ${MODELS.label}: ${((right(cases) / cases.length) * 100).toFixed(1)}% (${score(cases)} files)`);
  console.log(
    "The model sees each file's path, as it does in the app, and a convention often shows in the path.\n" +
      "Files no convention names are harder, so expect it to do worse on those.",
  );
}
