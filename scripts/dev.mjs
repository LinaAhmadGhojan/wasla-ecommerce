// Starts the FastAPI backend (8030) and the Next.js storefront (3030) together:
//   node scripts/dev.mjs            → development (hot reload)
//   node scripts/dev.mjs --prod     → production build + start
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const api = path.join(root, "apps", "api");
const web = path.join(root, "apps", "web");
const isWin = process.platform === "win32";
const py = path.join(api, ".venv", isWin ? "Scripts/python.exe" : "bin/python");
const prod = process.argv.includes("--prod");

if (!fs.existsSync(py) || !fs.existsSync(path.join(web, "node_modules"))) {
  console.error("Run the setup first:  npm run setup"); process.exit(1);
}
if (prod) {
  const b = spawnSync("npm", ["run", "build"], { cwd: web, stdio: "inherit", shell: isWin });
  if (b.status !== 0) process.exit(b.status ?? 1);
}

// The FastAPI demo seeds customer@wasla.test etc., so the login page may show them here.
// Against Laravel (API_ORIGIN) they don't exist and the box stays hidden.
process.env.NEXT_PUBLIC_DEMO_ACCOUNTS ??= "1";

const procs = [
  ["api", spawn(py, ["-m", "uvicorn", "app.main:app", "--port", "8030", ...(prod ? [] : ["--reload"])], { cwd: api, env: { ...process.env, PYTHONIOENCODING: "utf8" } })],
  ["web", spawn("npm", ["run", prod ? "start" : "dev"], { cwd: web, shell: isWin })],
];
const tag = (n) => (n === "api" ? "\x1b[36m[api]\x1b[0m" : "\x1b[35m[web]\x1b[0m");
for (const [name, p] of procs) {
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => process.stdout.write(String(d).split("\n").filter(Boolean).map((l) => `${tag(name)} ${l}`).join("\n") + "\n"));
  p.on("exit", (c) => { console.log(`${tag(name)} exited (${c})`); stop(); });
}
function stop() { for (const [, p] of procs) { try { isWin ? spawnSync("taskkill", ["/pid", String(p.pid), "/T", "/F"]) : p.kill(); } catch { /* already gone */ } } process.exit(0); }
process.on("SIGINT", stop); process.on("SIGTERM", stop);
console.log("\n  Store  → http://localhost:3030\n  Admin  → http://localhost:3030/admin   (admin@wasla.test / password)\n  API    → http://localhost:8030/docs\n");
