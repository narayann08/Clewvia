import { createMiddleware } from "langchain";

/**
 * The first thing the model does with a question is look something up. The
 * instructions ask for that too, but it skips it for a question it means to
 * decline. After one lookup it decides for itself.
 */
export const lookUpFirst = createMiddleware({
  name: "LookUpFirst",
  wrapModelCall: (request, handler) =>
    handler(request.messages.at(-1)?.type === "human" ? { ...request, toolChoice: "required" } : request),
});
