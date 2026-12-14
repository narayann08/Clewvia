import { z } from "zod";

/**
 * What the app sends with each question, beside the messages. The model never
 * sees it, and model.ts keeps it out of the traces.
 *
 * The token names the one analysis this conversation may read. No tool takes an
 * analysis id, so nothing written in a repository can point the agent at
 * another one.
 */
export const contextSchema = z.object({
  accessToken: z.string().min(1),
});

export type AgentContext = z.infer<typeof contextSchema>;
