// Screenshot helper (playwright-core + the system Chrome/Edge — no browser download).
//   node scripts/shots.mjs                       → all default pages, desktop + mobile
//   node scripts/shots.mjs /shop /cart --mobile  → specific paths
//   SHOT_LOGIN=customer node scripts/shots.mjs /profile
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SHOT_BASE ?? "http://localhost:3030";
const OUT = process.env.SHOT_OUT ?? path.resolve("../../docs/screenshots");
const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => fs.existsSync(p));

const args = process.argv.slice(2);
const only = args.filter((a) => a.startsWith("/"));
const mobileOnly = args.includes("--mobile");
const desktopOnly = args.includes("--desktop");
const full = !args.includes("--fold");
const login = process.env.SHOT_LOGIN; // customer | admin

const DEFAULT = [
  ["/", "01-home"], ["/shop", "02-shop"], ["/product/1", "03-product"], ["/product/2", "04-product-sleepwear"], ["/cart", "05-cart"],
  ["/express", "06-express"], ["/express/errand", "07-errand"], ["/browse", "08-browse"], ["/buy-from-anywhere", "09-buy-anywhere"], ["/login", "10-login"],
];

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true });

async function session(kind) {
  const isMobile = kind === "mobile";
  const ctx = await browser.newContext({
    viewport: isMobile ? { width: 390, height: 844 } : { width: 1360, height: 860 }, deviceScaleFactor: isMobile ? 2 : 1,
    isMobile, hasTouch: isMobile, locale: "ar-SY",
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  ✗ pageerror:", e.message.slice(0, 160)));
  page.on("console", (m) => m.type() === "error" && console.log("  ✗ console:", m.text().slice(0, 160)));
  if (login) {
    const email = login === "admin" ? "admin@wasla.test" : "customer@wasla.test";
    const r = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "password" }) });
    const j = await r.json();
    await page.addInitScript(([t, u]) => { localStorage.setItem("wasla_token", t); localStorage.setItem("wasla_user", u); }, [j.token, JSON.stringify(j.user)]);
  }
  return { ctx, page };
}

const jobs = only.length ? only.map((p) => [p, p.replace(/[\/?=&]+/g, "_").replace(/^_/, "") || "home"]) : DEFAULT;
for (const kind of ["desktop", "mobile"]) {
  if ((kind === "mobile" && desktopOnly) || (kind === "desktop" && mobileOnly)) continue;
  const { ctx, page } = await session(kind);
  for (const [p, name] of jobs) {
    console.log(`${kind} ${p}`);
    await page.goto(BASE + p, { waitUntil: "networkidle", timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(700);
    if (full) { // trigger lazy images before the full-page capture
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 90)); } window.scrollTo(0, 0); });
      await page.waitForTimeout(500);
    }
    await page.screenshot({ path: path.join(OUT, kind, `${name}.png`), fullPage: full });
  }
  await ctx.close();
}
await browser.close();
