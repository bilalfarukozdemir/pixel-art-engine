# pixel-art-engine

Kodla, piksel piksel çizilen piksel sanat motoru. Temel çizim hattında yapay zekâ,
diffusion ya da hazır asset yok: sprite, bina ve sahneler matematikle (şekil, palet,
ışık, outline) üretilir. Motor çizdiğini ışığa göre gölgelendirir, piksel hatalarını
bulur ve basit olanları düzeltir.

TypeScript. Çizim çekirdeği bağımlılıksız; GIF dışa aktarımı için yalnız `gifenc`
kullanılır. İsteğe bağlı karma görüntü hattı dış görselleri de işler.

## Bu teknikle yaptıklarımız

**Tower Defence** — 2D yatay bir telefon oyunu. Bütün sanat hattı bu motorla
üretiliyor (Painter → PNG/atlas → Phaser). Kale seviyeleri ve bosslar:

![Tower Defence: kale seviyeleri ve bosslar](examples/td-castles-bosses.png)

Kahramanlar ve savunma binaları (3× büyütülmüş):

![Tower Defence: kahramanlar ve binalar](examples/td-heroes-buildings.png)

**Veyra** — Türkçe/İngilizce anlatı RPG'si. Motorun çıktığı ilk çizim
betikleri burada yazıldı; aşağıdakiler o betiklerle üretildi.

![Veyra: portreler](examples/veyra-portraits.png)

![Veyra: düşmanlar](examples/veyra-enemies.png)

![Veyra: sahneler](examples/veyra-scenes.png)

## Hızlı başlangıç

```bash
npm install
npm run build
npm test
```

`npm run build` sonrasında depo kökünde bir `.mjs` dosyasıyla çalışır:

```js
import { writeFileSync } from "node:fs";
import { Painter, shadeForm, outline, inkOf, lintSprite, lintFix, formatLint } from "./dist/index.js";
import { encodePng } from "./dist/output/png.js"; // Node-only, ayrı import

const p = new Painter(32, 32);
p.ellipse(16, 16, 10, 10, "#c0504d");          // 1. düz renkle silueti çiz
shadeForm(p, 16, 16, { light: "top-left" });   // 2. ışık yönüne göre gölgelendir
outline(p, inkOf("#c0504d"));                  // 3. kontur çek
console.log(formatLint(lintSprite(p)));        // 4. piksel hatalarını listele
lintFix(p);                                    // 5. basit olanları düzelt
writeFileSync("kure.png", encodePng(p));
```

Tarayıcıda `src/output/canvas.ts` ile doğrudan Canvas'a çizilir; Node'da
`src/output/png.ts` bağımlılıksız PNG yazar.

## Gölgelendirme

`shadeForm` düz renkli bir bölgeyi tek ışık yönüne göre rampadan gölgelendirir. Küre
ve silindir formları var; kontura dokunmaz, ara renk üretmez. Üstte düz renk, altta
`shadeForm` (yeşil kürede ışık sağdan geliyor):

![shadeForm: düz renk ve gölgelendirilmiş hâli](reports/shading.png)

## Denetim ve otomatik düzeltme

`lintSprite` sık yapılan piksel hatalarını bulur: uçta kalan çıkıntı (`nub`), L-köşe
(`double`), düzensiz çizgi adımı (`jaggy`), `banding`, tek başına piksel (`stray`),
yastık gölge (`pillow`) ve palet sorunları. `lintFix` bunlardan `nub` ve `double`
olanları düzeltir, istenirse `stray` için de çalışır. Solda işaretli özgün çizim,
ortada düzeltilmiş hâli, sağda kalan bulgular:

![lintFix: işaretli, düzeltilmiş ve yeniden denetlenmiş çizimler](reports/lint-fix.png)

Lint sezgiseldir, sonuca her zaman gözle bak.

## Renk, çizgi ve doku

![Renk rampası, kontur, eğri, dither, izometrik kutu ve subpiksel örnekleri](reports/pixel-logic.png)

| İş | Fonksiyonlar |
|---|---|
| Gölgede soğuğa, ışıkta sıcağa kayan renk rampası | `hueRamp`, `inkOf` |
| Işığa göre değişen ya da renkli kontur | `selectiveOutline`, `colouredOutline` |
| Temiz merdiven çizgi ve eğri | `stairs`, `runCurve` |
| Kenar yumuşatma (AA) | `aaEllipse`, `aaPoly` |
| Dither ve bantlı gökyüzü | `ditherRect`, `ditherBands` |
| İzometrik kutu ve elmas | `isoBox`, `isoDiamond` |
| Yarım piksellik ara kare | `subpixelShift` |

Örnek görselleri yeniden üretmek için (`reports/` altına yazar):

```bash
npm run examples              # tariflerin önce/sonra karşılaştırması
npm run examples:pixel-logic  # renk, kontur, eğri, dither, izometrik
npm run examples:shading      # shadeForm
npm run examples:lint-fix     # lintFix
```

## Organik çizim ve efektler

Organik kenarlar için `stroke`, `wobblePoly`, `erode`, `roughTower`; tekrarlanabilir
gürültü için `H32`, `vnoise`, `fbm` var. Zamanlı efektler `Particles` ile kıvılcım,
toz ve seken parça üretir; `FxFrame` renk/ışık katmanlarını ayırır, `composite`
ışığı Bayer titreşimiyle kademelendirir. `renderEffect` varsayılan 1/120 saniyelik
sabit adımla çalışır; aynı tohum aynı kareleri üretir.

```ts
import { Painter, stroke, erode, fbm, renderEffect, sparkBurst, contactSheet } from "./src/index.js";

const rock = new Painter(32, 32);
rock.ellipse(16, 16, 10, 8, "#927a58");
stroke(rock, 8, 16, 24, 12, "#c9b28a", 2, 7);
erode(rock, 0.3, 7);
const height = fbm(0.5, 1.2, 4);
const frames = renderEffect(sparkBurst, { seed: 7, opts: { depth: 8 } });
const preview = contactSheet(frames, { cols: 6, scale: 2 });
```

### Sahne dekoru: döndürme, saçma, toz

`rotateImage` resmi en yakın komşuyla döndürüp yeni `Painter` üretir; `scatterPoints` tohumlanmış rastgelelikle sınırlar içine noktalar yerleştirir. `dustPuff` kısa, yukarı açılan bir toz bulutu üretir ve `renderEffect` ile karelere çevrilir.

```js
import { Painter, rotateImage, scatterPoints, mulberry32, dustPuff, renderEffect } from "./dist/index.js";

const source = new Painter(12, 10);
source.fill("#927a58");
source.rect(2, 2, 8, 6, "#c9b28a");
const crate = rotateImage(source, 14);
const places = scatterPoints({ x: 8, y: 12, w: 72, h: 44 }, 3, mulberry32(7), { minDist: 16 });
const scene = new Painter(96, 72);
for (const p of places) scene.blit(crate, p.x, p.y);
const dustFrames = renderEffect(dustPuff, { seed: 7 });
```

## Karma görüntü hattı

İsteğe bağlıdır: dışarıdan gelen bir görseli (yapay zekâ çıktısı dahil) piksel
ızgarasına ve sınırlı palete oturtur.
`resizeArea` alfa ağırlıklı küçültür ve yeni `Painter` döndürür; `chromaKey`,
`quantizeKMeans` ve `despeckle` verilen resmi yerinde işler. PNG okuma şimdilik
8-bit, interlace olmayan RGB/RGBA ile sınırlı.

```ts
import { readFileSync, writeFileSync } from "node:fs";
import { resizeArea, chromaKey, quantizeKMeans, despeckle } from "./src/index.js";
import { decodePng, encodePng } from "./src/output/png.js"; // Node-only

const source = decodePng(readFileSync("kaynak.png"));
chromaKey(source, { key: "#ff00ff" });
const sprite = resizeArea(source, 64); // en fazla kaynak genişliği; yükseklik orantılı
quantizeKMeans(sprite, 16, { seed: 7 });
despeckle(sprite, 6);
writeFileSync("sprite.png", encodePng(sprite));
```

## Dışa aktarım

Üretilen sprite Aseprite'ta rötuşlanabilir: `src/output/aseprite.ts` kareleri,
katmanları ve animasyon etiketlerini `.aseprite` dosyasına yazar.

```ts
import { encodeAseprite } from "./src/output/aseprite.js"; // Node-only, ayrı import

writeFileSync("okcu.aseprite", encodeAseprite({
  frames: [
    { delayMs: 120, layers: [{ name: "govde", painter: a1 }, { name: "yay", painter: a2 }] },
    { delayMs: 120, layers: [{ name: "govde", painter: b1 }, { name: "yay", painter: b2 }] },
  ],
  tags: [{ name: "atis", from: 0, to: 1 }],
}));
```

`encodeSheet` tek satırlık PNG, animasyon/süre/pivot JSON'u ve etiketli Aseprite
verisini birlikte döndürür; dosyaları çağıran yazar. `events` ve `hitStopMs`
anahtarları animasyon listesindeki sıfır tabanlı kare sıralarıdır; motor bu
metadata'yı çalıştırmaz.

```ts
import { Painter } from "./src/index.js";
import { encodeSheet } from "./src/output/sheet.js"; // Node-only

const idle = new Painter(32, 32);
idle.ellipse(16, 16, 6, 8, "#927a58");
const sheet = encodeSheet({
  frames: [idle],
  pivot: [16, 30],
  animations: { idle: { frames: [0], delays: [120] } },
}); // sheet.png: Buffer, sheet.json: string, sheet.aseprite: Buffer
```

## Saydamlık

`px(x, y, c)` düz RGBA üzerinde Porter-Duff source-over harmanlar. Saydam hedefe yarı
saydam renk yazınca RGB koyulaşmaz; yarı saydam katmanların alfa değeri de birleşir.

## Nereden okunur

- [GUIDE.md](GUIDE.md) — kısa başlangıç rehberi ve iş döngüsü
- [recipes/](recipes/) — bina, manzara, iç mekân, animasyon, UI tarifleri
- Teknik temelleri (renk, çizgi, okunurluk, temizlik, AA, dither, perspektif,
  subpiksel): Pixel Logic kitabından
  kendi cümlelerimizle özet; bkz. [GUIDE.md](GUIDE.md) ve [recipes/SOURCES.md](recipes/SOURCES.md)
- [reference/API.md](reference/API.md) — fonksiyon başvurusu
- [demo/](demo/) — motorun sınırlarını deneyen sahne kodları

## Lisans

[MIT](LICENSE)
