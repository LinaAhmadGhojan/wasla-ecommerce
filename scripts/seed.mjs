// Helpers that run Python inside the API venv:  node scripts/seed.mjs --reset   |   node scripts/seed.mjs --test
import { spawnSync } from "node:child_process";
import path from "node:path";

const api = path.resolve(import.meta.dirname, "..", "apps", "api");
const isWin = process.platform === "win32";
const py = path.join(api, ".venv", isWin ? "Scripts/python.exe" : "bin/python");
const args = process.argv.includes("--test") ? ["-m", "pytest", "-q"] : ["-m", "app.seed", ...(process.argv.includes("--reset") ? ["--reset"] : [])];
const r = spawnSync(py, args, { cwd: api, stdio: "inherit", env: { ...process.env, PYTHONIOENCODING: "utf8" } });
process.exit(r.status ?? 1);
