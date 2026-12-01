// Draws a small picture of every design for the app's Home screen and the
// "New site" list, so they show instantly instead of being built live.
// Run after adding or changing a design in assets/templates.js:
//   node tools/make-thumbs.mjs            (needs Playwright with Chromium)
// Writes assets/thumbs/<design id>.webp (390 x 520 at 1.5x, the top of the phone layout).
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = fileURLToPath(new URL("..", import.meta.url)), out = root + "assets/thumbs/";
mkdirSync(out, { recursive: true });
const W = 390, H = 520, DPR = 1.5, Q = 0.72;
const fonts = "https://fonts.googleapis.com/css2?family=Anton&family=Archivo+Black&family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800&family=Cormorant+Garamond:ital,wght@0,500;1,500&family=DM+Serif+Display&family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,500;0,9..144,600;1,9..144,400;1,9..144,500&family=Outfit:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,500;0,600;1,500&family=Space+Grotesk:wght@500;700&family=Syne:wght@700;800&family=Geist:wght@300;400;500;600;700;800&family=Instrument+Serif:ital@0;1&display=swap";
const page0 = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${fonts}">
<link rel="stylesheet" href="${pathToFileURL(root + "assets/templates.css")}">
<style>html,body{margin:0;background:#0C1117}#box{width:${W}px;height:${H}px;overflow:hidden}</style>
<div id="box"></div><canvas id="c" hidden></canvas>
<script src="${pathToFileURL(root + "assets/templates.js")}"></script>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
const tmp = root + "tools/.thumbs.html";
writeFileSync(tmp, page0);
await page.goto(pathToFileURL(tmp).href, { waitUntil: "networkidle" });
const ids = await page.evaluate(() => TEMPLATES.map(t => t.id));
let bytes = 0;
for (const id of ids) {
  await page.evaluate(id => { document.getElementById("box").innerHTML = tpRender(tplGet(id)); return document.fonts.ready; }, id);
  await page.waitForTimeout(60);
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: W, height: H } });
  /* Playwright only writes PNG or JPEG; the browser turns it into a much smaller WebP */
  const b64 = await page.evaluate(async ([src, q]) => {
    const img = new Image(); img.src = "data:image/png;base64," + src; await img.decode();
    const c = document.getElementById("c"); c.width = img.width; c.height = img.height;
    c.getContext("2d").drawImage(img, 0, 0);
    return c.toDataURL("image/webp", q).split(",")[1];
  }, [png.toString("base64"), Q]);
  const buf = Buffer.from(b64, "base64"); bytes += buf.length;
  writeFileSync(out + id + ".webp", buf);
}
await browser.close();
(await import("node:fs")).rmSync(tmp);
console.log(`Wrote ${ids.length} thumbnails to assets/thumbs (${Math.round(bytes / 1024)} KB in all)`);
