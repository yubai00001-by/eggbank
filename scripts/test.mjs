// `npm test` entry point: stage workerd outside the workspace when needed,
// then run the same `node --test test/*.mjs` command as before.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureWorkerdPath } from "./workerd-path.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await ensureWorkerdPath();
const child = spawn(process.execPath, ["--test", "test/*.mjs"], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
