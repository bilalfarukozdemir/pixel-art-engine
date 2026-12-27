// lintFix — önce/sonra tablosu. Çıktı: reports/lint-fix.png (x8).
// Sütunlar: lint işaretli orijinal, lintFix sonrası, lintFix sonrası lint işaretli.
// Satırlar: tam sayı merkezli daire (nub), elips (nub), L-köşeli merdivenler (double).
import { mkdirSync, writeFileSync } from "node:fs";
import { Painter, lintSprite, lintFix, markIssues, outline, stairs } from "../src/index.js";
import { encodePng, upscale } from "../src/output/png.js";

const INK = "#2b1d24", W = 32, S = 8;
const rows: Array<() => Painter> = [
  () => { const p = new Painter(W, W); p.ellipse(16, 16, 10, 10, "#c0504d"); outline(p, INK); return p; },
  () => { const p = new Painter(W, W); p.ellipse(16, 16, 12, 8, "#4a9e3c"); outline(p, INK); return p; },
  () => { const p = new Painter(W, W); stairs(p, 1, 1, 2, 1, 14, INK); p.px(15, 7, INK); p.px(7, 3, INK); stairs(p, 1, 14, 1, 1, 16, INK); return p; },
];
const sheet = new Painter(W * 3, W * rows.length);
sheet.fill("#e8e2d4");
rows.forEach((make, r) => {
  const a = make(), b = make();
  lintFix(b);
  [markIssues(a, lintSprite(a)), b, markIssues(b, lintSprite(b))].forEach((p, c) => {
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const q = p.get(x, y); if (q[3]) sheet.px(c * W + x, r * W + y, q); }
  });
});
const big = new Painter(sheet.w * S, sheet.h * S);
big.data.set(upscale(sheet, S));
mkdirSync("reports", { recursive: true });
writeFileSync("reports/lint-fix.png", encodePng(big));
console.log("reports/lint-fix.png");
