# HyperFrames Talking-Head 9:16 Template

Template video vertikal (`1080×1920`, `30 fps`) berbasis [HyperFrames](https://github.com/heygen-com/hyperframes) yang meniru gaya editing video referensi `references/video1.mp4` dan `references/video2.mp4`:

- **Tipografi Editorial Bertingkat (`editorial-mixed`, gaya `video2.mp4`)**:
  - Baris setup menggunakan **Playfair Display Bold** (serif editorial, huruf kapital, putih hangat `#E5E4E2`).
  - Baris hero menggunakan **Anton** (condensed ultra-bold, huruf kapital besar dengan bottom gradient fade mask).
  - Kata penekanan menggunakan merah tegas (`#EF2D2F` / `#D40103`) dengan soft radial glow di belakang teks.
  - Catatan/aside emosional menggunakan **Caveat SemiBold** (tulisan tangan miring `-4deg` berwarna merah dengan animasi tulis kiri-ke-kanan `clip-path`).
- **Tipografi Clean Impact (`impact-clean`, gaya `video1.mp4`)**:
  - Menggunakan **Bebas Neue** all-caps yang bersih dengan pop-in cepat 3–4 frame (`~0.11 s`).
- **Text-Behind-Subject (Opsional via Cutout)**:
  - Jika tersedia file cutout transparan (`cutoutSrc` dari `npx hyperframes remove-background`), template otomatis menempatkan teks di belakang subjek (`video -> captions -> cutout`) dan menggerakkan video dasar + cutout secara sinkron saat zoom.
  - Jika hanya menggunakan 1 video 9:16 standar hasil `scripts/clipper.py`, teks otomatis ditempatkan di **safe-zone atas (`top: 376px`)** agar wajah pembicara tetap bersih.
- **Pacing Kamera & Overlay**:
  - Mendukung instruksi AI untuk `wide`, `punch-in` (dengan edge-defocus pulse), `creep`, dan `pull-out`, serta `hook-badge`, `callout-pill`, `red-glow`, dan transisi `dip` / `flash`.

---

## Cara Menggunakan dengan Input Dinamis

### 1. Siapkan Input
1. **Video wajah 9:16** (hasil crop dari `scripts/clipper.py`, sebaiknya versi tanpa hardsub/ASS burn-in agar teks tidak bertumpuk).
2. **File JSON** berisi:
   - Array `words` word-level timestamp dari **Groq Whisper** (`{ word, start, end }`)
   - Dan/atau instruksi AI (`captions.phrases`, `camera`, `overlays`).
   - Lihat skema lengkap di [schema/input.schema.json](schema/input.schema.json) dan contoh di [assets/input.json](assets/input.json).

### 2. Terapkan Input ke Template
Jalankan dari folder `hyperframes-template/`:

```bash
node scripts/apply-input.mjs \
  --video ../workspace/clip_1.mp4 \
  --json ../workspace/ai_plan.json
```

Opsi tambahan:
- `--cutout path/to/speaker-cutout.webm` — mengaktifkan mode 3-layer *text-behind-speaker*.
- `--style editorial-mixed|impact-clean` — memilih preset gaya `video2` atau `video1`.
- `--hook "JUDUL HOOK"` — menampilkan hook badge di bagian atas.
- `--duration 40.5` — menimpa durasi total jika diperlukan.

Script ini akan:
1. Menyalin video ke `assets/speaker.mp4` dan membaca durasi aktual MP4 secara otomatis.
2. Menormalisasi JSON (mengelompokkan `words` Groq Whisper otomatis jika `phrases` belum dibuat AI, dan membuat pacing kamera default jika `camera` kosong).
3. Menulis `assets/input.json` dan `assets/timeline-data.js`, lalu memperbarui `data-duration` di `index.html`.

### 3. Cek, Preview, dan Render
```bash
npm run sync     # sinkronisasi ulang dari assets/input.json
npm run check    # audit lint, runtime, layout, safe-zone, dan kontras
npm run dev      # preview interaktif di browser / HyperFrames Studio
npm run render   # render ke MP4 (membutuhkan FFmpeg di PATH atau Docker)
```
