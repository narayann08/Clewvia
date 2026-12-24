/** A reason the person asking should read as it is. */
export class AskError extends Error {}

/** The model answered without a lookup above its answer. Its own class so the eval can count it. */
export class AnsweredUnlooked extends AskError {}
