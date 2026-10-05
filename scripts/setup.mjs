// One-command setup:  node scripts/setup.mjs   (or: npm run setup)
//  1) Python venv + API dependencies   2) demo database (admin / customer accounts, ~190 products with photos)   3) web dependencies
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const api = path.join(root, "apps", "api");
const web = path.join(root, "apps", "web");
const isWin = process.platform === "win32";
const venvPy = path.join(api, ".venv", isWin ? "Scripts/python.exe" : "bin/python");

function run(cmd, args, cwd, env = {}) {
  console.log(`\n$ ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", shell: isWin && !cmd.includes(path.sep), env: { ...process.env, PYTHONIOENCODING: "utf8", ...env } });
  if (r.status !== 0) { console.error(`\n✗ failed: ${cmd} ${args.join(" ")}`); process.exit(r.status ?? 1); }
}
function findPython() {
  for (const c of isWin ? ["py", "python"] : ["python3", "python"]) {
    const r = spawnSync(c, ["--version"], { shell: isWin, encoding: "utf8" });
    if (r.status === 0 && /Python 3\.(1[1-9]|[2-9]\d)/.test(r.stdout + r.stderr)) return c;
  }
  console.error("✗ Python 3.11+ is required (https://www.python.org/downloads/)"); process.exit(1);
}

const major = Number(process.versions.node.split(".")[0]);
if (major < 20) { console.error(`✗ Node.js 20+ is required (found ${process.versions.node})`); process.exit(1); }

if (!fs.existsSync(venvPy)) run(findPython(), ["-m", "venv", ".venv"], api);
run(venvPy, ["-m", "pip", "install", "--quiet", "--upgrade", "pip"], api);
run(venvPy, ["-m", "pip", "install", "--quiet", "-r", "requirements.txt"], api);
if (!fs.existsSync(path.join(api, "wasla.db"))) run(venvPy, ["-m", "app.seed"], api);
else console.log("\n• wasla.db already exists — keeping your data (run `npm run seed:reset` to start over)");
run("npm", ["install", "--no-audit", "--no-fund"], web);

console.log(`
✔ Ready.  Start everything with:   npm run dev
   Store  → http://localhost:3030        API docs → http://localhost:8030/docs
   Admin  → http://localhost:3030/admin   (admin@wasla.test / password)
   Customer account: customer@wasla.test / password`);
