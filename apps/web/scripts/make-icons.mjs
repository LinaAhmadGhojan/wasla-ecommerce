// Renders the official logo (public/brand/wasla-logo.svg) to every icon size the web app / PWA / Android app needs.
//   node scripts/make-icons.mjs            → public/icons/*  and  ../mobile/icons/* (launcher icons, if apps/mobile exists)
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => fs.existsSync(p));
const svg = fs.readFileSync(path.resolve("public/brand/wasla-logo.svg"), "utf8");
const TEAL = "#016D77";
const uri = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");

/** full = the logo exactly as designed; safe = logo shrunk into the maskable safe zone; fg = transparent bg, white artwork only (adaptive icon foreground) */
const html = (size, mode) => {
  if (mode === "full") return `<body style="margin:0"><img src="${uri}" width="${size}" height="${size}" style="display:block"></body>`;
  const inner = Math.round(size * (mode === "fg" ? 0.62 : 0.74));
  const off = Math.round((size - inner) / 2);
  const bg = mode === "fg" ? "transparent" : TEAL;
  // the logo svg has its own teal square; for the foreground we recolour it: teal → transparent
  const fgSvg = mode === "fg" ? svg.replace('<rect width="1000" height="1000" fill="#016D77"/>', "") : null;
  const src = fgSvg ? "data:image/svg+xml;base64," + Buffer.from(fgSvg).toString("base64") : uri;
  return `<body style="margin:0;background:${bg};width:${size}px;height:${size}px"><img src="${src}" width="${inner}" height="${inner}" style="position:absolute;left:${off}px;top:${off}px"></body>`;
};

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
async function render(file, size, mode = "full") {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(html(size, mode));
  await page.screenshot({ path: file, omitBackground: mode === "fg", clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
}

const out = path.resolve("public/icons");
await render(`${out}/favicon-32.png`, 32);
await render(`${out}/icon-192.png`, 192);
await render(`${out}/icon-512.png`, 512);
await render(`${out}/icon-maskable-512.png`, 512, "safe");
await render(`${out}/apple-touch-icon.png`, 180);
await render(`${out}/favicon-256.png`, 256);

const mobile = path.resolve("../mobile");
if (fs.existsSync(mobile)) {
  const res = path.join(mobile, "resources");
  await render(`${res}/icon-only.png`, 1024);
  await render(`${res}/icon-foreground.png`, 1024, "fg");
  await render(`${res}/icon-background.png`, 1024, "safe");
  await render(`${res}/splash.png`, 2732, "full");
}
await browser.close();
console.log("icons written to", out);
