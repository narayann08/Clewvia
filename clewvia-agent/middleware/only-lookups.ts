import { createMiddleware } from "langchain";
import { contextSchema } from "../context";
import { appUrl } from "../tools/app";
import { lookups } from "../tools/lookups";

const allowed = new Set<unknown>(lookups.map((lookup) => lookup.name));

/**
 * Leaves the agent its seven lookups and nothing else.
 *
 * Deep Agents always adds a planner, a filesystem and sub-agents. Besides not
 * being needed, a call to one of them would appear as a step above an answer
 * that looked nothing up.
 */
export const onlyLookups = createMiddleware({
  name: "OnlyLookups",
  contextSchema,
  // Stop before the model is asked anything. Left to the tools, a missing
  // setting would reach the model as a failed lookup for it to write around.
  beforeAgent: () => {
    appUrl();
  },
  wrapModelCall: (request, handler) =>
    handler({ ...request, tools: request.tools.filter((tool) => allowed.has(tool.name)) }),
  // Hiding a tool doesn't stop a model naming it.
  wrapToolCall: (request, handler) => {
    if (!allowed.has(request.toolCall.name)) throw new Error("there is no such lookup");
    return handler(request);
  },
});
