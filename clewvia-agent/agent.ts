import { defineDeepAgent } from "managed-deepagents";
import { contextSchema } from "./context";
import { lookUpFirst } from "./middleware/look-up-first";
import { onlyLookups } from "./middleware/only-lookups";
import { retryCutStream } from "./middleware/retry-cut-stream";
import { model } from "./model";
import { lookups } from "./tools/lookups";

// The system prompt is instructions.md.
export const agent = defineDeepAgent({
  name: "clewvia-agent",
  model,
  tools: lookups,
  middleware: [onlyLookups, lookUpFirst, retryCutStream],
  contextSchema,
});
