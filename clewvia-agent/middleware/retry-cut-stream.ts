import { modelRetryMiddleware } from "langchain";

/**
 * Google sometimes ends a reply partway, which would end the whole question.
 * That one error gets one more try. Anything else, such as the daily quota
 * running out, fails straight away, because asking again wouldn't help.
 */
export const retryCutStream = modelRetryMiddleware({
  maxRetries: 1,
  retryOn: (error) => error.message.includes("Failed to parse stream"),
  // The default writes the error into the conversation as if it were an answer.
  onFailure: "error",
});
