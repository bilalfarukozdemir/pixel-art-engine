// Işık yönüne göre form gölgelendirme.
//
// Düz renkle boyanmış bir silueti, tek bir ışık kaynağına göre rampadan ton
// seçerek gölgelendirir. Gölge konturu takip etmez (yastık gölge olmaz): her
// pikselin tonu, yüzeyin o noktada ışığa ne kadar döndüğüne göre seçilir.
// Tarif: ../../recipes/shading.md
import type { Painter } from "../core/painter.js";
import { hex, type ColorInput, type RGBA } from "../core/color.js";
import { hueRamp } from "../palette/index.js";

/** Yüzeyin hacim varsayımı. */
export type ShadeForm = "sphere" | "cylinderX" | "cylinderY";

/** Işığın geldiği yön: hazır ad ya da ekran koordinatında [x, y, z] (y aşağı, z izleyiciye doğru). */
export type LightDir =
  | "top-left" | "top" | "top-right" | "left" | "right" | "bottom-left" | "bottom" | "bottom-right"
  | readonly [number, number, number];

export interface ShadeOptions {
  /** Işık yönü. Varsayılan "top-left". */
  light?: LightDir;
  /** Hacim varsayımı. sphere: siluetin kenarından içe doğru kubbe; cylinderY: dikey eksenli silindir (gövde, ağaç, sütun); cylinderX: yatay eksenli. Varsayılan "sphere". */
  form?: ShadeForm;
  /** Koyudan açığa tonlar; taban ton ortadadır (index floor(n/2)). Varsayılan: hueRamp(bölgenin rengi, {steps: 5}). */
  ramp?: ReadonlyArray<ColorInput>;
  /** Bu aydınlığın altı gölge tonlarına düşer (0..1). Varsayılan 0.45. */
  shadowAt?: number;
  /** Bu aydınlığın üstü ışık tonlarına çıkar (0..1). Aradaki her şey taban renk. Varsayılan 0.9. */
  highlightAt?: number;
  /** Işık almayan yüzün alacağı taban aydınlık 0..1. Varsayılan 0.15. */
  ambient?: number;
  /** Gölge tarafında kenara bir ton açık yansıyan ışık ekler. Varsayılan false. */
  reflect?: boolean;
  /** Bu boyuttan küçük tek tonlu kırıntılar komşu tona katılır (gürültü/stray önlemi). 1 = kapalı. Varsayılan 2. */
  minCluster?: number;
}

const PRESETS: Record<string, readonly [number, number, number]> = {
  "top-left": [-1, -1, 0.9], top: [0, -1, 0.9], "top-right": [1, -1, 0.9],
  left: [-1, 0, 0.9], right: [1, 0, 0.9],
  "bottom-left": [-1, 1, 0.9], bottom: [0, 1, 0.9], "bottom-right": [1, 1, 0.9],
};

function lightVector(l: LightDir): [number, number, number] {
  const v = typeof l === "string" ? PRESETS[l] : l;
  if (!v) throw new RangeError(`unknown light: ${String(l)}`);
  const n = Math.hypot(v[0], v[1], v[2]);
  if (!(n > 0)) throw new RangeError("light vector must be non-zero");
  return [v[0] / n, v[1] / n, v[2] / n];
}

/**
 * (x, y)'deki pikselle aynı renkte, 4-bağlantılı bölgeyi ışık yönüne göre
 * gölgelendirir. Bölge dışındaki piksellere (kontur dahil) dokunmaz.
 * Seçilen tonlar rampadan birebir gelir; ara renk üretilmez.
 * Değiştirilen piksel sayısını döner.
 */
export function shadeForm(p: Painter, x: number, y: number, opts: ShadeOptions = {}): number {
  const { w, h, data } = p;
  x |= 0; y |= 0;
  if (x < 0 || y < 0 || x >= w || y >= h) return 0;
  const seed = p.get(x, y);
  if (seed[3] === 0) return 0;

  // 1) Bölge: aynı RGBA, 4-bağlantılı taşma dolgusu.
  const inR = new Uint8Array(w * h);
  const same = (i: number) =>
    data[i * 4] === seed[0] && data[i * 4 + 1] === seed[1] && data[i * 4 + 2] === seed[2] && data[i * 4 + 3] === seed[3];
  const stack = [y * w + x];
  inR[y * w + x] = 1;
  const cells: number[] = [];
  while (stack.length) {
    const i = stack.pop()!;
    cells.push(i);
    const cx = i % w, cy = (i / w) | 0;
    for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (!inR[j] && same(j)) { inR[j] = 1; stack.push(j); }
    }
  }
  const isIn = (cx: number, cy: number) => cx >= 0 && cy >= 0 && cx < w && cy < h && inR[cy * w + cx] === 1;

  const ramp: RGBA[] = (opts.ramp ?? hueRamp(seed, { steps: 5 })).map((c) => hex(c));
  if (ramp.length < 2) throw new RangeError("ramp needs at least 2 colours");
  const n = ramp.length;
  const ambient = Math.min(1, Math.max(0, opts.ambient ?? 0.15));
  const L = lightVector(opts.light ?? "top-left");
  const form = opts.form ?? "sphere";

  // 2) Her piksel için yüzey normali.
  const nx = new Float64Array(w * h), ny = new Float64Array(w * h), nz = new Float64Array(w * h);
  const edgeDist = new Float64Array(w * h);
  // Kenar uzaklığı (öklid, bölge dışı en yakın piksele). Sprite boyutları için kaba kuvvet yeterli.
  const outside: number[] = [];
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (const i of cells) { const cx = i % w, cy = (i / w) | 0; minX = Math.min(minX, cx); maxX = Math.max(maxX, cx); minY = Math.min(minY, cy); maxY = Math.max(maxY, cy); }
  for (let cy = minY - 1; cy <= maxY + 1; cy++)
    for (let cx = minX - 1; cx <= maxX + 1; cx++)
      if (!isIn(cx, cy)) outside.push(cx, cy);
  for (const i of cells) {
    const cx = i % w, cy = (i / w) | 0;
    let best = Infinity;
    for (let k = 0; k < outside.length; k += 2) {
      const dx = outside[k] - cx, dy = outside[k + 1] - cy, d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
    edgeDist[i] = Math.sqrt(best);
  }

  if (form === "sphere") {
    // Kenardan içe dairesel profil: h = sqrt(r² - (r - d)²); sonra 3x3 yumuşatma (orta eksen kırışığını azaltır).
    let r = 0;
    for (const i of cells) r = Math.max(r, edgeDist[i]);
    const hRaw = new Float64Array(w * h);
    for (const i of cells) { const d = Math.min(r, edgeDist[i] - 0.5); hRaw[i] = Math.sqrt(Math.max(0, r * r - (r - d) * (r - d))); }
    const hs = new Float64Array(w * h);
    for (const i of cells) {
      const cx = i % w, cy = (i / w) | 0;
      let s = 0, c = 0;
      for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) {
        const ex = cx + xx, ey = cy + yy;
        s += isIn(ex, ey) ? hRaw[ey * w + ex] : 0; c++;
      }
      hs[i] = s / c;
    }
    const H = (cx: number, cy: number) => (isIn(cx, cy) ? hs[cy * w + cx] : 0);
    for (const i of cells) {
      const cx = i % w, cy = (i / w) | 0;
      const gx = (H(cx + 1, cy) - H(cx - 1, cy)) / 2, gy = (H(cx, cy + 1) - H(cx, cy - 1)) / 2;
      const len = Math.hypot(gx, gy, 1);
      nx[i] = -gx / len; ny[i] = -gy / len; nz[i] = 1 / len;
    }
  } else {
    // Silindir: her satırın (cylinderY) ya da sütunun (cylinderX) kendi açıklığı içinde yarım daire kesit.
    const vertical = form === "cylinderY";
    if (form !== "cylinderX" && !vertical) throw new RangeError(`unknown form: ${String(form)}`);
    for (const i of cells) {
      const cx = i % w, cy = (i / w) | 0;
      let a = vertical ? cx : cy, b = a;
      if (vertical) { while (isIn(a - 1, cy)) a--; while (isIn(b + 1, cy)) b++; }
      else { while (isIn(cx, a - 1)) a--; while (isIn(cx, b + 1)) b++; }
      const mid = (a + b) / 2, half = (b - a + 1) / 2;
      const u = Math.max(-1, Math.min(1, ((vertical ? cx : cy) - mid) / half));
      const z = Math.sqrt(1 - u * u);
      if (vertical) { nx[i] = u; ny[i] = 0; } else { nx[i] = 0; ny[i] = u; }
      nz[i] = z;
    }
  }

  // 3) Aydınlık → rampa indeksi.
  const mid = Math.floor(n / 2), hiN = n - 1 - mid;
  const shadowAt = opts.shadowAt ?? 0.45, highlightAt = opts.highlightAt ?? 0.9;
  if (!(shadowAt > 0 && shadowAt < highlightAt && highlightAt < 1)) throw new RangeError("need 0 < shadowAt < highlightAt < 1");
  const idx = new Int32Array(w * h).fill(-1);
  // Silindir ışığın eksen boyunca gelen bileşenini hiç alamaz; tepe noktası da
  // tam ışık alsın diye aydınlık, kesit düzlemine düşen ışık boyuna bölünür.
  const reach = form === "cylinderY" ? Math.hypot(L[0], L[2]) : form === "cylinderX" ? Math.hypot(L[1], L[2]) : 1;
  for (const i of cells) {
    const lit = reach > 0 ? Math.min(1, Math.max(0, nx[i] * L[0] + ny[i] * L[1] + nz[i] * L[2]) / reach) : 0;
    const t = ambient + (1 - ambient) * lit;
    // Taban ton (ortadaki) aydınlık yüzün büyük kısmını kaplar; ışık tonları yalnız
    // en çok dönen küçük alana, gölge tonları ışık almayan tarafa düşer.
    if (t < shadowAt) idx[i] = Math.min(mid - 1, Math.floor((t / shadowAt) * mid));
    else if (t < highlightAt || hiN === 0) idx[i] = mid;
    else idx[i] = mid + 1 + Math.min(hiN - 1, Math.floor(((t - highlightAt) / (1 - highlightAt)) * hiN));
  }

  // 4) Yansıyan ışık: gölge tarafındaki kenar pikselleri bir ton açılır.
  if (opts.reflect) {
    const lxy = Math.hypot(L[0], L[1]);
    if (lxy > 0) {
      const add: number[] = [];
      for (const i of cells) {
        if (edgeDist[i] > 1.01) continue;
        const nxy = Math.hypot(nx[i], ny[i]);
        if (nxy === 0) continue;
        const away = -(nx[i] * L[0] + ny[i] * L[1]) / (nxy * lxy);
        if (away > 0.5 && idx[i] <= 1) add.push(i);
      }
      for (const i of add) idx[i] = Math.min(n - 1, idx[i] + 1);
    }
  }

  // 5) Küçük kırıntıları en çok temas ettiği komşu tona kat.
  const minCluster = Math.max(1, Math.floor(opts.minCluster ?? 2));
  if (minCluster > 1) {
    for (let pass = 0; pass < 4; pass++) {
      const seen = new Uint8Array(w * h);
      let changed = false;
      for (const s of cells) {
        if (seen[s]) continue;
        const comp: number[] = [], st = [s], v = idx[s];
        seen[s] = 1;
        while (st.length) {
          const i = st.pop()!; comp.push(i);
          const cx = i % w, cy = (i / w) | 0;
          for (const [ex, ey] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]) {
            if (!isIn(ex, ey)) continue;
            const j = ey * w + ex;
            if (!seen[j] && idx[j] === v) { seen[j] = 1; st.push(j); }
          }
        }
        if (comp.length >= minCluster) continue;
        const votes = new Map<number, number>();
        for (const i of comp) {
          const cx = i % w, cy = (i / w) | 0;
          for (const [ex, ey] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]) {
            if (!isIn(ex, ey)) continue;
            const u = idx[ey * w + ex];
            if (u !== v) votes.set(u, (votes.get(u) ?? 0) + 1);
          }
        }
        let bestV = v, bestC = 0;
        for (const [u, c] of votes) if (c > bestC || (c === bestC && Math.abs(u - v) < Math.abs(bestV - v))) { bestV = u; bestC = c; }
        if (bestV !== v) { for (const i of comp) idx[i] = bestV; changed = true; }
      }
      if (!changed) break;
    }
  }

  // 6) Yaz (karıştırmadan, birebir rampa rengi).
  for (const i of cells) {
    const c = ramp[idx[i]];
    data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; data[i * 4 + 3] = c[3] ?? 255;
  }
  return cells.length;
}
