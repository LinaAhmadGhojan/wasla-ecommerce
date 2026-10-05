// Finds elements wider than the viewport on mobile:  node scripts/overflow.mjs /product/2
import { chromium } from "playwright-core";
import fs from "node:fs";

const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
for (const p of process.argv.slice(2).filter((a) => a.startsWith("/"))) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "ar-SY" });
  const page = await ctx.newPage();
  await page.goto((process.env.SHOT_BASE ?? "http://localhost:3030") + p, { waitUntil: "networkidle" });
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const bad = [];
    document.querySelectorAll("body *").forEach((el) => {
      const b = el.getBoundingClientRect();
      if (b.width > 0 && (b.right > vw + 1 || b.left < -1)) bad.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 70)} [${Math.round(b.left)}..${Math.round(b.right)}]`);
    });
    return { vw, scrollW: document.documentElement.scrollWidth, bad: bad.slice(0, 14) };
  });
  console.log(p, r.vw, r.scrollW, "\n  " + r.bad.join("\n  "));
  await page.screenshot({ path: `../../docs/screenshots/mobile/_ov${p.replace(/\//g, "_")}.png`, fullPage: false });
  await ctx.close();
}
await browser.close();
