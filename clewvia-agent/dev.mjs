// Builds the agent and runs it locally: what `mda dev` does, without hot
// reload. `mda dev` can't start on Windows: 0.11.2 looks for npx.exe, and Node
// installs npx.cmd. Once that's fixed, delete this and use `mda dev`.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PORT = "2024";
const root = fileURLToPath(new URL(".", import.meta.url));
const build = fileURLToPath(new URL(".mda/build/", import.meta.url));

// Anything already set in the shell wins over the file.
if (!existsSync(`${root}.env`)) throw new Error("clewvia-agent/.env is missing. The README lists what goes in it.");
process.loadEnvFile(`${root}.env`);

function run(command, cwd, env = {}) {
  // A shell, because npm and the installed commands are .cmd files on Windows.
  const { status } = spawnSync(command, { cwd, stdio: "inherit", shell: true, env: { ...process.env, ...env } });
  if (status !== 0) process.exit(status ?? 1);
}

run("npx mda build", root);
run("npm install --no-audit --no-fund", build);
// Lets a local request in without a LangSmith key, as `mda dev` does. The
// server only listens on this machine.
run(`npx langgraphjs dev --no-browser --host 127.0.0.1 --port ${PORT}`, build, { MDA_LOCAL_DEV: "1" });
