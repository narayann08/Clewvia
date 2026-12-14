// What the agent server is sent for one question. Here by itself so the
// evaluation asks exactly as the app does.

export const AGENT = "clewvia-agent";

export function questionRun(question: string, credential: string) {
  return {
    assistant_id: AGENT,
    input: { messages: [{ role: "user", content: question }] },
    context: { accessToken: credential },
    stream_mode: ["messages-tuple", "updates"],
    on_disconnect: "cancel",
    // A question stopped a moment ago may not have finished stopping.
    multitask_strategy: "interrupt",
  };
}
