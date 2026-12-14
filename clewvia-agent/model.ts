import { ChatGoogleGenerativeAI } from "@langchain/google-genai";

/**
 * LangChain passes the run context along with every model call and records it
 * in the trace, so the signed credential would be readable in LangSmith. It's
 * dropped from what gets recorded. The call itself never used it.
 */
class UntracedContextModel extends ChatGoogleGenerativeAI {
  protected override _getCallOptionsForTracing(
    options: this["ParsedCallOptions"],
  ): this["ParsedCallOptions"] {
    const recorded = { ...options };
    Reflect.deleteProperty(recorded, "context");
    return recorded;
  }
}

export const model = new UntracedContextModel({
  model: "gemini-3.5-flash-lite",
});
