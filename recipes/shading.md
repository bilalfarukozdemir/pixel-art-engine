# Işık ve form gölgelendirme tarifi

Tek bir ışık kaynağı seç ve her yüzeyin tonunu, o yüzeyin ışığa ne kadar
döndüğüne göre ver. Gölge konturu takip etmez.

## Kurallar

- **Tek ışık yönü.** Sahnedeki her nesne aynı yönden aydınlanır. Varsayılan sol
  üst: göz okumaya alışık olduğu için en kolay okunan yön.
- **Yastık gölgeden kaçın.** Konturdan merkeze doğru açılan halkalar ışık yönü
  belirtmez; nesneyi şişirilmiş gibi gösterir (bkz. anti-aliasing.md "Banding").
  Gölgeyi ışığın karşı tarafına topla.
- **Taban renk baskın kalsın.** Aydınlık yüzün büyük kısmı taban tondur. Işık
  tonları yalnız ışığa en çok dönen küçük alana düşer; her yeri açarsan nesne
  solgunlaşır.
- **Gölge tarafında birkaç ton yeter.** Rampanın koyu yarısı ışık almayan yüze
  yayılır; terminatör (ışıkla gölgenin buluştuğu çizgi) formu en çok anlatan yerdir.
- **Yansıyan ışık az ve ince.** Gölge tarafındaki kenara bir ton açık şerit,
  nesneyi zeminden ayırır. Abartılırsa yeniden yastık gölgeye döner.
- **Kırıntı bırakma.** Tek pikselik ton adaları gürültü gibi okunur; komşu tona kat.

## Motorda

- `shadeForm(p, x, y, opts)`: (x, y)'deki pikselle aynı renkteki bölgeyi seçer
  ve rampadan ton atar. Bölge dışına (kontur dahil) dokunmaz; ara renk üretmez.
- Akış: silueti düz taban renkle çiz, `shadeForm` ile gölgelendir, sonra kontur
  (`outline` / `selectiveOutline`). Kontur önce çizilirse de olur; bölgeye girmez.
- `form`: `sphere` (kenardan içe kubbe; yuvarlak, organik şekiller), `cylinderY`
  (gövde, ağaç, sütun), `cylinderX` (kütük, boru).
- `light`: `"top-left"` vb. ya da `[x, y, z]`. z büyüdükçe ışık önden gelir ve
  ton farkı azalır.
- `shadowAt` / `highlightAt`: taban tonun kapladığı alanı ayarlar.
- `reflect: true`: gölge tarafına yansıyan ışık.
- Görsel: `npm run examples:shading` → `reports/shading.png`.
