import { ChatGoogleGenerativeAI } from "@langchain/google-genai";

/**
 * LangChain passes the run context along with every model call and records it
 * in the trace, so the signed credential would be readable in LangSmith. It's
 * dropped from what gets recorded. The call itself never used it.
 */
class LookupModel extends ChatGoogleGenerativeAI {
  protected override _getCallOptionsForTracing(
    options: this["ParsedCallOptions"],
  ): this["ParsedCallOptions"] {
    const recorded = { ...options };
    Reflect.deleteProperty(recorded, "context");
    return recorded;
  }

  /**
   * LangChain says "required" for "call some tool". This adapter only knows
   * Gemini's word for it, and takes any other as the name of a tool.
   */
  override invocationParams(options?: this["ParsedCallOptions"]) {
    return super.invocationParams(
      options?.tool_choice === "required" ? { ...options, tool_choice: "any" } : options,
    );
  }
}

export const model = new LookupModel({
  model: "gemini-3.5-flash-lite",
});
