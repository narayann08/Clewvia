import { existsSync } from "node:fs";
import path from "node:path";

// The web app's environment, for a script that runs outside it. Next reads
// .env.local by itself; nothing else does. Import this first, before anything
// that reads process.env. As in Next, what's already set wins over the file.

const file = path.resolve(".env.local");
if (!existsSync(file)) throw new Error(`There's no ${file}. Run this from the repository's root, with .env.local filled in.`);
process.loadEnvFile(file);
