// ============================================================
// Sprite lint — temizlik (clean-up) aşamasının otomatik ilk turu.
// Kaynak: recipes/line-art.md, recipes/anti-aliasing.md, recipes/cleanup.md.
//
// Bulduğu sorunlar:
//   nub      siluetin ucunda kısa çıkıntı ("meme ucu"): uçtaki sıra, yanındaki
//            adımlardan kısa. Tam sayı merkez+yarıçaplı elipslerde sık görülür.
//   double   1px çizgide tek tek L-köşe ("çift piksel"); çizgiyi o noktada
//            kalınlaştırır. Yalnız ince çizgilere bakılır: köşe, kolları ve
//            devamı en fazla 3 aynı renkli komşuya sahip olmalı. Dolgu
//            alanları ve baştan sona 2px kalın (4-bağlantılı) çizgiler
//            işaretlenmez; ikincisi bir kalınlık/stil tercihidir.
//   jaggy    merdivende iki uzun adım arasında kalan tek kısa adım
//            ("bir sırayı kendinden büyüklerle çevreleme" kuralı).
//   banding  iki 1px çizginin aynı boyda, merdiven boyunca yapışık gitmesi.
//   stray    düz bir alanın ortasında tek başına kalmış piksel (gürültü).
//   pillow   yastık gölge: tonlar ışık yönüne değil, siluetin kenarına olan
//            uzaklığa göre değişiyor (konturdan içe halka halka açılan gölge).
//   colors   renk sayısı sınırı aşıyor.
//   similar  gözün ayırt edemeyeceği kadar yakın iki renk.
//   pureBlack saf #000000 kullanımı (renkli koyu ton önerilir).
//
// Bu bir sezgisel kontroldür, hakem değildir: her bulgu görüntüye bakılarak
// değerlendirilir. "Lint temiz" demek "sanat iyi" demek değildir.
// ============================================================
import { Painter } from "../core/painter.js";
import { colorDistance, luma, type RGBA } from "../core/color.js";

export type LintKind = "nub" | "double" | "jaggy" | "banding" | "stray" | "pillow" | "colors" | "similar" | "pureBlack";

export interface LintIssue {
  kind: LintKind;
  severity: "warn" | "info";
  /** Sorunlu bölgenin kutusu (native piksel). */
  x: number; y: number; w: number; h: number;
  message: string;
}

export interface LintOptions {
  /** Bu sayının üstündeki benzersiz renk "colors" uyarısı verir. Varsayılan 16 (sprite). */
  maxColors?: number;
  /** Bu uzaklığın altındaki renk çiftleri "similar" bilgisi verir. Varsayılan 20. */
  similarDistance?: number;
  /** Opak sayılacak minimum alfa. Varsayılan 128. */
  minAlpha?: number;
  /** pillow eşiği: tonun kenar uzaklığıyla açıklanan payı (0..1). Varsayılan 0.75. */
  pillowThreshold?: number;
}

export interface LintReport {
  issues: LintIssue[];
  colors: number;
  counts: Record<LintKind, number>;
}

const MESSAGES: Record<LintKind, string> = {
  nub: "Siluetin ucunda kısa çıkıntı (meme ucu). Düz uç, yanındaki adımlardan uzun olmalı: uçtaki sırayı uzat ya da sil.",
  double: "1px çizgide L-köşe (çift piksel). Köşedeki pikseli sil; merdiven incelir.",
  jaggy: "Merdivende kısa adım iki uzun adımın arasında. Adımları tekdüze yap (2'lerin arasına 1 koyma) veya AA ile yumuşat.",
  banding: "İki 1px çizgi aynı boyda yapışık gidiyor (banding). Bir uçtan piksel ekle/sil veya AA ile kır.",
  stray: "Düz alanda tek başına piksel. Kasıtlı parıltı değilse kaldır; gürültü gibi okunur.",
  pillow: "Yastık gölge: tonlar konturdan içe halka halka değişiyor, ışık yönü okunmuyor. Tek bir ışık yönü seç, gölgeyi karşı tarafa topla (shadeForm).",
  colors: "Renk sayısı sınırı aşıyor. Yakın tonları birleştir, rampaları paylaştır.",
  similar: "İki renk neredeyse aynı; bu boyutta ayırt edilmez. Birleştir veya farkı artır.",
  pureBlack: "Saf siyah kullanılmış. Paletten türeyen koyu renkli ton (inkOf) daha canlı durur.",
};

const SEVERITY: Record<LintKind, "warn" | "info"> = {
  nub: "warn",
  double: "warn", jaggy: "warn", banding: "warn", stray: "info", pillow: "warn",
  colors: "warn", similar: "info", pureBlack: "info",
};

/** Renk ızgarası: opak pikselde 24-bit RGB anahtarı, şeffafta -1. */
function colorGrid(p: Painter, minAlpha: number): Int32Array {
  const g = new Int32Array(p.w * p.h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++)
    g[j] = p.data[i + 3] >= minAlpha ? (p.data[i] << 16) | (p.data[i + 1] << 8) | p.data[i + 2] : -1;
  return g;
}

interface Run { a: number; b: number; len: number; lineLike: boolean; }

/**
 * Bir satırın (axis=h) ya da sütunun (axis=v) aynı renkli maksimal koşuları.
 * lineLike: koşunun hiçbir pikselinin dik eksende aynı renkte komşusu yok (1px çizgi).
 */
function buildRuns(g: Int32Array, w: number, h: number, axis: "h" | "v"): Map<number, Run>[] {
  const lines = axis === "h" ? h : w;
  const len = axis === "h" ? w : h;
  const at = (line: number, pos: number): number => {
    if (line < 0 || pos < 0 || line >= lines || pos >= len) return -1;
    return axis === "h" ? g[line * w + pos] : g[pos * w + line];
  };
  const out: Map<number, Run>[] = [];
  for (let line = 0; line < lines; line++) {
    const m = new Map<number, Run>();
    let pos = 0;
    while (pos < len) {
      const c = at(line, pos);
      if (c === -1) { pos++; continue; }
      let end = pos;
      while (end + 1 < len && at(line, end + 1) === c) end++;
      let lineLike = true;
      for (let q = pos; q <= end && lineLike; q++)
        if (at(line - 1, q) === c || at(line + 1, q) === c) lineLike = false;
      const run: Run = { a: pos, b: end, len: end - pos + 1, lineLike };
      for (let q = pos; q <= end; q++) m.set(q, run);
      pos = end + 1;
    }
    out.push(m);
  }
  return out;
}

function box(kind: LintKind, x: number, y: number, w: number, h: number): LintIssue {
  return { kind, severity: SEVERITY[kind], x, y, w, h, message: MESSAGES[kind] };
}

/** Aynı türden, birbirine değen/çakışan kutuları tek kutuda birleştirir. */
function mergeIssues(issues: LintIssue[]): LintIssue[] {
  const out: LintIssue[] = [];
  for (const kind of Object.keys(MESSAGES) as LintKind[]) {
    let list = issues.filter((i) => i.kind === kind);
    let merged = true;
    while (merged) {
      merged = false;
      const next: LintIssue[] = [];
      for (const it of list) {
        const hit = next.find((o) =>
          it.x <= o.x + o.w && o.x <= it.x + it.w && it.y <= o.y + o.h && o.y <= it.y + it.h);
        if (hit && kind !== "colors" && kind !== "similar" && kind !== "pureBlack") {
          const x0 = Math.min(hit.x, it.x), y0 = Math.min(hit.y, it.y);
          const x1 = Math.max(hit.x + hit.w, it.x + it.w), y1 = Math.max(hit.y + hit.h, it.y + it.h);
          hit.x = x0; hit.y = y0; hit.w = x1 - x0; hit.h = y1 - y0;
          merged = true;
        } else next.push({ ...it });
      }
      list = next;
    }
    out.push(...list);
  }
  return out;
}

/**
 * Yastık gölge tespiti. Her opak parça (8-bağlantılı) için iç piksellerin
 * siluet kenarına uzaklığı (chamfer, tuval dışı şeffaf sayılır) bulunur; en dış
 * halka (kontur) atlanır. Uzaklık tam sayı kovalarına ayrılır ve parlaklık
 * varyansının kovalar arası payı (R²) hesaplanır. Işık yönüyle gölgelenmiş
 * formda aynı uzaklıktaki pikseller (ışık ve gölge tarafı) çok farklıdır, R²
 * düşüktür; yastık gölgede her halka tek tondur, R² yüksektir. Düz dolgu
 * (varyans yok) ve ince parçalar (3'ten az iç halka) atlanır.
 */
function pillowIssues(g: Int32Array, w: number, h: number, threshold: number): LintIssue[] {
  const out: LintIssue[] = [];
  const W = w + 2, H = h + 2;
  // Kenar uzaklığı: 1 piksellik şeffaf çerçeveli ızgarada iki geçişli chamfer (1, √2).
  const D = new Float64Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const ix = x - 1, iy = y - 1;
      D[y * W + x] = ix < 0 || iy < 0 || ix >= w || iy >= h || g[iy * w + ix] === -1 ? 0 : Infinity;
    }
  const R2 = Math.SQRT2;
  for (let y = 1; y < H; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (D[i] === 0) continue;
      D[i] = Math.min(D[i], D[i - 1] + 1, D[i - W] + 1, D[i - W - 1] + R2, D[i - W + 1] + R2);
    }
  for (let y = H - 2; y >= 0; y--)
    for (let x = W - 2; x >= 1; x--) {
      const i = y * W + x;
      if (D[i] === 0) continue;
      D[i] = Math.min(D[i], D[i + 1] + 1, D[i + W] + 1, D[i + W + 1] + R2, D[i + W - 1] + R2);
    }
  const seen = new Uint8Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (g[s] === -1 || seen[s]) continue;
    const comp: number[] = [], st = [s];
    seen[s] = 1;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    while (st.length) {
      const i = st.pop()!;
      comp.push(i);
      const cx = i % w, cy = (i / w) | 0;
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      for (let yy = -1; yy <= 1; yy++)
        for (let xx = -1; xx <= 1; xx++) {
          const nx = cx + xx, ny = cy + yy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (!seen[j] && g[j] !== -1) { seen[j] = 1; st.push(j); }
        }
    }
    if (comp.length < 40) continue;
    const bins = new Map<number, number[]>();
    const colors = new Set<number>();
    const all: number[] = [];
    for (const i of comp) {
      const d = D[(((i / w) | 0) + 1) * W + (i % w) + 1];
      if (d < 1.5) continue;
      const k = g[i];
      colors.add(k);
      const L = luma([(k >> 16) & 255, (k >> 8) & 255, k & 255, 255]);
      const b = Math.floor(d);
      let arr = bins.get(b);
      if (!arr) bins.set(b, (arr = []));
      arr.push(L);
      all.push(L);
    }
    if (bins.size < 3 || colors.size < 2) continue;
    const mean = (a: number[]) => a.reduce((t, v) => t + v, 0) / a.length;
    const m = mean(all);
    let total = 0, within = 0;
    for (const v of all) total += (v - m) * (v - m);
    if (Math.sqrt(total / all.length) < 0.04) continue;
    for (const a of bins.values()) { const mm = mean(a); for (const v of a) within += (v - mm) * (v - mm); }
    const r2 = 1 - within / total;
    if (r2 >= threshold) {
      const it = box("pillow", x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      it.message = `R²=${r2.toFixed(2)}. ` + it.message;
      out.push(it);
    }
  }
  return out;
}

/** Sprite'ı tarar ve temizlik önerilerini döndürür. Tuvali değiştirmez. */
export function lintSprite(p: Painter, opts: LintOptions = {}): LintReport {
  const { issues, colors } = scanIssues(p, opts);
  const merged = mergeIssues(issues);
  const counts = { nub: 0, double: 0, jaggy: 0, banding: 0, stray: 0, pillow: 0, colors: 0, similar: 0, pureBlack: 0 } as Record<LintKind, number>;
  for (const it of merged) counts[it.kind]++;
  return { issues: merged, colors, counts };
}

/** Birleştirilmemiş ham bulgular (lintFix piksel piksel çalışır). */
function scanIssues(p: Painter, opts: LintOptions & { lineOnly?: boolean }): { issues: LintIssue[]; colors: number } {
  const { w, h } = p;
  const minAlpha = opts.minAlpha ?? 128;
  const g = colorGrid(p, minAlpha);
  const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? -1 : g[y * w + x]);
  const issues: LintIssue[] = [];

  // --- nub: siluet ucunda kısa çıkıntı (yalnız alfa maskesi) ---
  const solid = (x: number, y: number): boolean => at(x, y) !== -1;
  for (const axis of ["h", "v"] as const) {
    const lines = axis === "h" ? h : w, len = axis === "h" ? w : h;
    const S = (line: number, pos: number): boolean => (axis === "h" ? solid(pos, line) : solid(line, pos));
    for (let line = 0; line < lines; line++) {
      let pos = 0;
      while (pos < len) {
        if (!S(line, pos)) { pos++; continue; }
        let end = pos;
        while (end + 1 < len && S(line, end + 1)) end++;
        for (const out of [-1, 1]) {
          // uç sıra: dış taraf (line+out) boyunca [pos-1, end+1] tamamen boş
          let isTip = true;
          for (let q = pos - 1; q <= end + 1 && isTip; q++) if (S(line + out, q)) isTip = false;
          if (!isTip || !S(line - out, pos) || !S(line - out, end)) continue;
          let a2 = pos, b2 = end;
          while (S(line - out, a2 - 1)) a2--;
          while (S(line - out, b2 + 1)) b2++;
          const L = end - pos + 1;
          if (pos - a2 > L && b2 - end > L)
            issues.push(axis === "h" ? box("nub", pos, line, L, 1) : box("nub", line, pos, 1, L));
        }
        pos = end + 1;
      }
    }
  }

  const same8 = (x: number, y: number, c: number): number => {
    let n = 0;
    for (let yy = -1; yy <= 1; yy++)
      for (let xx = -1; xx <= 1; xx++) if ((xx || yy) && at(x + xx, y + yy) === c) n++;
    return n;
  };

  // --- double: L-köşe (yalnız 1px çizgilerde) ---
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = at(x, y);
      if (c === -1) continue;
      const L = at(x - 1, y) === c, R = at(x + 1, y) === c, U = at(x, y - 1) === c, D = at(x, y + 1) === c;
      if (+L + +R + +U + +D !== 2 || (L && R) || (U && D)) continue;
      const dx = L ? -1 : 1, dy = U ? -1 : 1;
      if (at(x + dx, y + dy) === c) continue; // 2x2 blok köşesi, çizgi değil
      // Yalnız 1px çizgiler: köşe, iki kolu ve devam pikseli en fazla 3 aynı renkli
      // 8-komşuya sahip olmalı. 2px kalın çapraz dolgu şeridinde (ör. kulak içi)
      // pikseller 4+ komşuludur; o bir alan kenarıdır, çizgi değil.
      const thin = (px: number, py: number): boolean => same8(px, py, c) <= 3;
      if (!thin(x, y) || !thin(x + dx, y) || !thin(x, y + dy)) continue;
      // Merdiven devam ediyorsa (dik kol yatayda, yatay kol dikeyde sürüyorsa) çift piksel.
      // Ayrıca çizgi L'nin iki dış ucundan da en az bir piksel sürmeli (ya da tuval
      // kenarına dayanmalı): aksi hâlde bu bir çizgi değil, kalın bir dolgu
      // şeridinden kalan kısa kırıntıdır.
      const outward = (ex: number, ey: number, skip: number[][]): boolean => {
        for (let yy = -1; yy <= 1; yy++)
          for (let xx = -1; xx <= 1; xx++) {
            const nx = ex + xx, ny = ey + yy;
            if (!(xx || yy)) continue;
            // Tuval kenarına dayanan çizgi tuvalin dışında sürüyor sayılır.
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) return true;
            if (at(nx, ny) === c && !skip.some(([sx, sy]) => sx === nx && sy === ny)) return true;
          }
        return false;
      };
      const isDouble = (cx: number, cy: number, outer: [number, number]): boolean => {
        if (at(cx, cy) !== c || !thin(cx, cy)) return false;
        const skip = [[x, y], [x + dx, y], [x, y + dy], [cx, cy]];
        return outward(outer[0], outer[1], skip) && outward(cx, cy, skip);
      };
      if (isDouble(x - dx, y + dy, [x + dx, y]) || isDouble(x + dx, y - dy, [x, y + dy]))
        issues.push(box("double", x, y, 1, 1));
    }

  // --- jaggy: merdivende vadi adımı ---
  for (const axis of ["h", "v"] as const) {
    const runs = buildRuns(g, w, h, axis);
    const lines = runs.length;
    for (let line = 0; line < lines; line++) {
      const seen = new Set<Run>();
      for (const run of runs[line].values()) {
        if (seen.has(run)) continue;
        seen.add(run);
        if (!run.lineLike) continue;
        for (const s of [-1, 1]) {
          const prev = line + s >= 0 && line + s < lines ? runs[line + s].get(run.a - 1) : undefined;
          const next = line - s >= 0 && line - s < lines ? runs[line - s].get(run.b + 1) : undefined;
          if (!prev || !next || prev.b !== run.a - 1 || next.a !== run.b + 1) continue;
          if (!prev.lineLike || !next.lineLike) continue;
          // aynı renk: koşu haritaları renk ayırmıyor, piksel üzerinden doğrula
          const c = axis === "h" ? at(run.a, line) : at(line, run.a);
          const cp = axis === "h" ? at(prev.b, line + s) : at(line + s, prev.b);
          const cn = axis === "h" ? at(next.a, line - s) : at(line - s, next.a);
          if (cp !== c || cn !== c) continue;
          if (prev.len > run.len && next.len > run.len) {
            issues.push(axis === "h" ? box("jaggy", run.a, line, run.len, 1) : box("jaggy", line, run.a, 1, run.len));
          }
        }
      }
    }
  }

  // --- banding: merdiven boyunca yapışık eşit 1px çizgiler ---
  for (const axis of ["v", "h"] as const) {
    const runs = buildRuns(g, w, h, axis); // axis=v: sütun koşuları
    const lines = runs.length;
    const colorOf = (line: number, pos: number): number => (axis === "v" ? at(line, pos) : at(pos, line));
    const hugs: { line: number; a: number; b: number }[] = [];
    for (let line = 0; line + 1 < lines; line++) {
      const seen = new Set<Run>();
      for (const run of runs[line].values()) {
        if (seen.has(run)) continue;
        seen.add(run);
        if (run.len < 2 || !run.lineLike) continue;
        const other = runs[line + 1].get(run.a);
        if (!other || other.a !== run.a || other.b !== run.b || !other.lineLike) continue;
        if (colorOf(line, run.a) === colorOf(line + 1, run.a)) continue;
        hugs.push({ line, a: run.a, b: run.b });
      }
    }
    for (const hg of hugs) {
      const chained = hugs.some((o) => o !== hg && Math.abs(o.line - hg.line) === 1 &&
        (o.a === hg.b + 1 || o.b === hg.a - 1));
      if (!chained) continue;
      issues.push(axis === "v" ? box("banding", hg.line, hg.a, 2, hg.b - hg.a + 1) : box("banding", hg.a, hg.line, hg.b - hg.a + 1, 2));
    }
  }

  // --- stray: düz alanda tek piksel ---
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const c = at(x, y);
      if (c === -1) continue;
      const n = at(x - 1, y - 1);
      if (n === -1 || n === c) continue;
      let uniform = true;
      for (let yy = -1; yy <= 1 && uniform; yy++)
        for (let xx = -1; xx <= 1; xx++)
          if ((xx || yy) && at(x + xx, y + yy) !== n) { uniform = false; break; }
      if (uniform) issues.push(box("stray", x, y, 1, 1));
    }

  // --- pillow: ton, kenar uzaklığıyla açıklanıyorsa yastık gölge ---
  if (opts.lineOnly) return { issues, colors: 0 };
  issues.push(...pillowIssues(g, w, h, opts.pillowThreshold ?? 0.75));

  // --- renk kontrolleri ---
  const firstAt = new Map<number, number>();
  for (let j = 0; j < g.length; j++) if (g[j] !== -1 && !firstAt.has(g[j])) firstAt.set(g[j], j);
  const keys = [...firstAt.keys()];
  const maxColors = opts.maxColors ?? 16;
  if (keys.length > maxColors) {
    const it = box("colors", 0, 0, w, h);
    it.message = `${keys.length} renk (sınır ${maxColors}). ` + it.message;
    issues.push(it);
  }
  const rgb = (k: number): RGBA => [(k >> 16) & 255, (k >> 8) & 255, k & 255, 255];
  const hexOf = (k: number): string => "#" + k.toString(16).padStart(6, "0");
  const simD = opts.similarDistance ?? 20;
  for (let i = 0; i < keys.length; i++)
    for (let j = i + 1; j < keys.length; j++) {
      if (colorDistance(rgb(keys[i]), rgb(keys[j])) >= simD) continue;
      const pos = firstAt.get(keys[j])!;
      const it = box("similar", pos % w, Math.floor(pos / w), 1, 1);
      it.message = `${hexOf(keys[i])} ≈ ${hexOf(keys[j])}. ` + it.message;
      issues.push(it);
    }
  if (firstAt.has(0)) {
    const pos = firstAt.get(0)!;
    issues.push(box("pureBlack", pos % w, Math.floor(pos / w), 1, 1));
  }

  return { issues, colors: keys.length };
}

/** Raporu okunur satırlara çevirir (ajan çıktısı / konsol için). */
export function formatLint(report: LintReport): string {
  if (report.issues.length === 0) return `Lint temiz (${report.colors} renk). Yine de görüntüye bak.`;
  const lines = report.issues.map((i) =>
    `[${i.severity}] ${i.kind} @ (${i.x},${i.y}) ${i.w}x${i.h}: ${i.message}`);
  const sum = (Object.entries(report.counts) as [LintKind, number][])
    .filter(([, n]) => n > 0).map(([k, n]) => `${k}=${n}`).join(", ");
  return `${report.colors} renk; ${sum}\n` + lines.join("\n");
}

const MARK: Record<LintKind, RGBA> = {
  nub: [255, 220, 0, 220],
  double: [255, 40, 60, 200], jaggy: [255, 150, 0, 200], banding: [230, 40, 230, 200],
  stray: [0, 220, 255, 200], pillow: [70, 130, 255, 90], colors: [0, 0, 0, 0], similar: [80, 255, 120, 160], pureBlack: [0, 0, 0, 0],
};

/**
 * Sorunlu bölgeleri renkli bindirmeyle işaretlenmiş bir KOPYA döndürür
 * (nub sarı, double kırmızı, jaggy turuncu, banding mor, stray camgöbeği, pillow mavi, similar yeşil).
 * Büyütüp görsel incelemede kullan.
 */
export function markIssues(p: Painter, report: LintReport): Painter {
  const out = new Painter(p.w, p.h);
  out.data.set(p.data);
  for (const it of report.issues) {
    const c = MARK[it.kind];
    if (c[3] === 0) continue;
    for (let y = it.y; y < it.y + it.h; y++)
      for (let x = it.x; x < it.x + it.w; x++) out.px(x, y, c);
  }
  return out;
}

// ------------------------------------------------------------
// Otomatik düzeltme
// ------------------------------------------------------------

/** lintFix'in düzeltebildiği bulgu türleri. */
export type FixableKind = "nub" | "double" | "stray";

export interface LintFixOptions extends LintOptions {
  /** Düzeltilecek türler. Varsayılan ["nub", "double"]. stray kasıtlı parıltıyı (göz) da siler; isteyerek aç. */
  kinds?: ReadonlyArray<FixableKind>;
  /** En fazla tur sayısı (her tur yeniden tarar). Varsayılan 8. */
  maxPasses?: number;
}

export interface LintFixResult {
  /** Türe göre düzeltilen bulgu sayısı. */
  fixed: Record<FixableKind, number>;
  /** Düzeltmeden önceki rapor. */
  before: LintReport;
  /** Düzeltmeden sonraki rapor. */
  after: LintReport;
}

/**
 * Lint'in basit bulgularını tuval üzerinde düzeltir (tuvali DEĞİŞTİRİR):
 *   double  L-köşe pikseli silinir; yerine köşenin dış tarafındaki renk gelir
 *           (şeffafsa şeffaf). Çizgi çapraz bağlı kalır.
 *   nub     uçtaki kısa sıra bir sıra içeri çekilir: uç sıranın renkleri arkasındaki
 *           sıraya yazılır, uç sıra şeffaf olur. Kontur korunur, uç düzleşir.
 *   stray   tek piksel, onu çevreleyen düz rengin aynısı olur.
 * Her düzeltme ayrı denenir ve yalnız toplam çizgi sorununu (nub, double, jaggy,
 * banding ve seçili türler) azaltıyorsa kalır; yeni sorun doğuran geri alınır.
 * Tur, ilerleme olmayana dek tekrarlanır. Sonucu her zaman görüntüde kontrol et.
 */
export function lintFix(p: Painter, opts: LintFixOptions = {}): LintFixResult {
  const kinds = new Set<FixableKind>(opts.kinds ?? ["nub", "double"]);
  const maxPasses = Math.max(1, Math.floor(opts.maxPasses ?? 8));
  const minAlpha = opts.minAlpha ?? 128;
  const before = lintSprite(p, opts);
  const fixed: Record<FixableKind, number> = { nub: 0, double: 0, stray: 0 };
  const { w, h, data } = p;
  const get = (x: number, y: number): RGBA | null => {
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    const i = (y * w + x) * 4;
    return data[i + 3] >= minAlpha ? [data[i], data[i + 1], data[i + 2], data[i + 3]] : null;
  };
  const put = (x: number, y: number, c: RGBA | null): void => {
    const i = (y * w + x) * 4;
    if (c) { data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = c[3]; }
    else { data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0; }
  };
  const key = (c: RGBA | null): string => (c ? c.join() : "-");

  // Skor: düzeltilebilir türler + düzeltmenin doğurabileceği çizgi sorunları.
  const scored = new Set<LintKind>(["nub", "double", "jaggy", "banding", ...kinds]);
  const lineOpts = { ...opts, lineOnly: true };
  // Düzeltmenin çevresindeki pencerede (±8 px) skor; önce/sonra aynı pencereyle
  // ölçüldüğü için pencere kenarının etkisi iki tarafta da aynıdır.
  const M = 8;
  const score = (x0: number, y0: number, x1: number, y1: number): number => {
    const ax = Math.max(0, x0 - M), ay = Math.max(0, y0 - M), bx = Math.min(w - 1, x1 + M), by = Math.min(h - 1, y1 + M);
    const cw = bx - ax + 1, ch = by - ay + 1, win = new Painter(cw, ch);
    for (let y = 0; y < ch; y++) win.data.set(data.subarray(((ay + y) * w + ax) * 4, ((ay + y) * w + bx + 1) * 4), y * cw * 4);
    return scanIssues(win, lineOpts).issues.filter((i) => scored.has(i.kind)).length;
  };

  /** Tek bulguyu uygular; değişen pikselleri [i, eskiRGBA] olarak döner (uygulanamazsa null). */
  const apply = (it: LintIssue): Array<[number, RGBA | null]> | null => {
    const undo: Array<[number, RGBA | null]> = [];
    const set = (x: number, y: number, c: RGBA | null) => { undo.push([y * w + x, get(x, y)]); put(x, y, c); };
    const kind = it.kind as FixableKind;
    if (kind === "stray") { set(it.x, it.y, get(it.x - 1, it.y - 1)); return undo; }
    if (kind === "double") {
      const { x, y } = it;
      const c = get(x, y);
      if (!c) return null;
      // Kolların yönü: köşenin aynı renkli 4-komşuları; yerine köşenin dış tarafındaki çoğunluk rengi.
      const same = (ax: number, ay: number) => key(get(ax, ay)) === key(c);
      const dx = same(x - 1, y) ? -1 : 1, dy = same(x, y - 1) ? -1 : 1;
      const votes = new Map<string, { c: RGBA | null; n: number }>();
      for (const [ox, oy] of [[x - dx, y], [x, y - dy], [x - dx, y - dy]]) {
        const o = get(ox, oy);
        if (key(o) === key(c)) continue;
        const v = votes.get(key(o)) ?? { c: o, n: 0 };
        v.n++; votes.set(key(o), v);
      }
      let best: { c: RGBA | null; n: number } | null = null;
      for (const v of votes.values()) if (!best || v.n > best.n) best = v;
      set(x, y, best ? best.c : null);
      return undo;
    }
    // nub: kutu uç sıradır. 1x1 kutuda yön belirsiz: önce yatay (üst/alt boş), sonra dikey.
    const x0 = it.x, y0 = it.y, x1 = it.x + it.w - 1, y1 = it.y + it.h - 1;
    const outward = (hz: boolean): number => {
      for (const o of [-1, 1]) {
        let empty = true;
        for (let q = (hz ? x0 : y0) - 1; q <= (hz ? x1 : y1) + 1 && empty; q++)
          if (hz ? get(q, y0 + o) : get(x0 + o, q)) empty = false;
        if (empty) return o;
      }
      return 0;
    };
    let horiz = it.h === 1, out = outward(horiz);
    if (!out && it.w === 1 && it.h === 1) { horiz = false; out = outward(false); }
    if (!out) return null;
    // Uç sıranın renkleri arkasındaki sıraya yazılır, uç sıra boşalır.
    for (let k = 0; k < (horiz ? it.w : it.h); k++) {
      const tx = horiz ? x0 + k : x0, ty = horiz ? y0 : y0 + k;
      const c = get(tx, ty);
      set(tx - (horiz ? 0 : out), ty - (horiz ? out : 0), c);
      set(tx, ty, null);
    }
    return undo;
  };

  for (let pass = 0; pass < maxPasses; pass++) {
    const raw = scanIssues(p, lineOpts).issues.filter((i) => kinds.has(i.kind as FixableKind));
    let progress = false;
    for (const it of raw) {
      const bx0 = it.x - 1, by0 = it.y - 1, bx1 = it.x + it.w, by1 = it.y + it.h;
      const was = score(bx0, by0, bx1, by1);
      const undo = apply(it);
      if (!undo) continue;
      // Yalnız toplam sorunu azaltan düzeltme kalır; yeni jaggy/banding doğuran geri alınır.
      if (score(bx0, by0, bx1, by1) < was) { fixed[it.kind as FixableKind]++; progress = true; }
      else for (let k = undo.length - 1; k >= 0; k--) { const [i, c] = undo[k]; put(i % w, (i / w) | 0, c); }
    }
    if (!progress) break;
  }
  return { fixed, before, after: lintSprite(p, opts) };
}
