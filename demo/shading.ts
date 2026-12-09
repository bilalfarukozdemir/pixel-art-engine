// Işık yönüne göre gölgelendirme — önce/sonra tablosu.
// Çıktı: reports/shading.png (x6). Üst sıra düz renk, alt sıra shadeForm.
// Sütunlar: küre (sol üst ışık), küre + yansıyan ışık, küre (sağdan ışık),
// dikey silindir, iki elipsten blob, yatay fasulye.
import { mkdirSync, writeFileSync } from "node:fs";
import { Painter, shadeForm, outline, inkOf, type ShadeOptions } from "../src/index.js";
import { encodePng, upscale } from "../src/output/png.js";

const W = 40, S = 6;
const cases: Array<[(p: Painter) => void, ShadeOptions]> = [
  [(p) => p.ellipse(20, 20, 13.5, 13.5, "#c0504d"), {}],
  [(p) => p.ellipse(20, 20, 13.5, 13.5, "#c0504d"), { reflect: true }],
  [(p) => p.ellipse(20, 20, 13.5, 13.5, "#4a9e3c"), { light: "right" }],
  [(p) => p.rect(12, 4, 16, 32, "#8a6a4a"), { form: "cylinderY" }],
  [(p) => { p.ellipse(16, 22, 10.5, 9.5, "#5a7fc4"); p.ellipse(25, 16, 9.5, 8.5, "#5a7fc4"); }, { reflect: true }],
  [(p) => p.ellipse(20, 20, 15.5, 8.5, "#d9a441"), {}],
];

const sheet = new Painter(W * cases.length, W * 2);
sheet.fill("#1c1a24");
cases.forEach(([draw, opts], k) => {
  for (const row of [0, 1]) {
    const p = new Painter(W, W);
    draw(p);
    if (row) shadeForm(p, 20, 20, opts);
    outline(p, inkOf(p.get(20, 20)));
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const c = p.get(x, y); if (c[3]) sheet.px(k * W + x, row * W + y, c); }
  }
});
const big = new Painter(sheet.w * S, sheet.h * S);
big.data.set(upscale(sheet, S));
mkdirSync("reports", { recursive: true });
writeFileSync("reports/shading.png", encodePng(big));
console.log("reports/shading.png");
