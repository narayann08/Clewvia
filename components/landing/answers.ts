// Two answers the app really gave about the landing page's sample repository,
// copied as they came back. Like sample.ts, they're taken again rather than
// edited if the sample changes.

/** The explanation stored for this file when someone pressed Explain on it. */
export const EXPLAINED = {
  path: "src/utils/pick.js",
  lines: 17,
  body: [
    "The file `src/utils/pick.js` provides a JavaScript utility function designed to extract a subset of properties from an object. It takes an object and an array of keys, then returns a new object containing only the specified keys that exist within the source object.",
    "Because it imports 0 files in this repository, this utility is entirely self-contained and relies only on native JavaScript functionality.",
    "It is imported by 2 files in this repository: `src/controllers/user.controller.js` and `src/middlewares/validate.js`. These neighbours rely on `src/utils/pick.js` to filter and select specific data fields, such as request query parameters or user attributes, ensuring that only expected properties are processed or returned.",
  ],
};

/** A question put to Ask on the map with nothing selected, its one lookup, and the answer. */
export const ASKED = {
  question: "Where is authentication handled?",
  searched: "auth",
  found: 6,
  lead: "Authentication is handled across several files where `auth` appears in the path:",
  files: [
    { path: "src/middlewares/auth.js", note: "role: middleware" },
    { path: "src/controllers/auth.controller.js", note: "role: controller" },
    { path: "src/routes/v1/auth.route.js", note: "role: router" },
    { path: "src/services/auth.service.js", note: "role: service" },
    { path: "src/validations/auth.validation.js", note: "role: model, suggested by a model" },
    { path: "tests/integration/auth.test.js", note: "role: test" },
  ],
};
