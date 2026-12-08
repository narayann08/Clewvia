import { readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { MapShell } from "@/components/map/shell";
import { readParseResult } from "@/parser/validate";

// Scaffolding. The parser's output for one real repository, checked in so the
// map can be built with no account, database or network; it goes once
// analyses are stored. Written from github.com/mckaywrigley/chatbot-ui at
// 81328b61d2a4ab597a7a057be70e785cf756d9f8 by
// `pnpm parse <clone> --out fixtures/chatbot-ui.json`.
const FIXTURE = path.join(process.cwd(), "fixtures", "chatbot-ui.json");
const REPOSITORY = "mckaywrigley/chatbot-ui";

export const metadata: Metadata = { title: `Preview · ${REPOSITORY}` };

export default function PreviewPage() {
  // Read through the same check as `pnpm parse --read`: a fixture that has
  // drifted from the contract fails here, not somewhere in the canvas.
  const { adapter, files, edges } = readParseResult(readFileSync(FIXTURE, "utf8"));
  return <MapShell repository={REPOSITORY} adapter={adapter} files={files} edges={edges} />;
}
