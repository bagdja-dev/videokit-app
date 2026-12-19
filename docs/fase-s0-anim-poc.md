# Fase F0 — PoC gaya visual Studio Animasi

> Plan: `plan/videokit/animation-studio/execution-plan.md` §F0. Tanggal: 17 Des 2026. Branch: `feat/anim-studio-f0`.
>
> **Status:** **LOLOS (17 Des 2026).** Nandang menilai PoC valid. Suara contoh terdengar aneh → ditangani di F2a / AS-D5. Varian gaya final belum dipilih.

## Cara mencoba

1. `node scripts/make-anim-samples.mjs` membuat audio dialog contoh di `public/dev-samples/anim/` (pakai suara TTS bawaan macOS "Damayanti", hanya untuk uji lip-sync; suara channel diputuskan di AS-D5). Tanpa langkah ini lab tetap jalan dengan durasi & mulut dari perkiraan teks.
2. Jalankan app seperti biasa, login, buka **`/dev/anim-lab/`**.
3. Di lab:
   - **Gaya:** *Mainan halus* (toon 3 tingkat + outline) vs *Low-poly flat*.
   - **Solver:** nyala vs mati (pose mentah), untuk melihat dampak spring, napas, kedip, dan anggukan saat bicara.
   - **Yang diputar:** *Episode contoh* (klik kalimat untuk lompat) atau *Uji satu gerakan* (pilih tokoh + gesture, diputar berulang).
   - **Uji determinisme** dan **Render MP4 1080×1920**.
4. Otomatis: `npm run e2e:anim` (opsi `ANIM_STYLE=flat`, `ANIM_RAW=1`, `SKIP_BUILD=1`). MP4 dan potongan frame ada di `e2e-output/anim_*`.

Pratinjau gambar: [`fase-s0-anim-gaya.jpg`](fase-s0-anim-gaya.jpg) (atas: mainan halus, bawah: low-poly flat) dan [`fase-s0-anim-solver.jpg`](fase-s0-anim-solver.jpg) (berpasangan: solver nyala | mati).

## Yang dibangun

| Bagian | Lokasi | Isi |
|---|---|---|
| Tipe data | `src/core/anim/types.ts` | Sendi, pose, gesture, ekspresi, viseme, CharacterSpec, EpisodeScript v1 (subset F0) |
| Karakter | `core/anim/character/build.ts` | 19 sendi bernama (hierarki `Group` = kerangka, tanpa rigging), badan kurus/sedang/gemuk, 3 gaya rambut, jas/blazer/kemeja, aksesori peci/kacamata/dasi/id card |
| Wajah 2.5D | `core/anim/character/face.ts` | Tekstur kanvas di cangkang bola depan kepala: 5 ekspresi, 6 bentuk mulut, kedip, arah pandang, kumis. Digambar ulang hanya bila keadaan berubah |
| Gaya | `core/anim/style.ts`, `shapes.ts` | `toy`: geometri halus + `MeshToonMaterial` gradasi 3 tingkat + outline inverted hull (shader). `flat`: low-poly + flat shading |
| Gerak | `core/anim/motion/library.ts` | 10 pose, 7 gesture (kaget-mundur, menunjuk, tepuk jidat, angkat bahu, bertolak pinggang, bicara, menyodorkan) |
| Solver | `core/anim/motion/solver.ts` | Lintasan pose kunci (gesture baru memotong yang lama), spring per sendi pada grid tetap 1/240 dtk (ujung lebih lambat → follow-through/overshoot), root kumulatif, lookAt (kepala 42%, sisanya mata), napas/goyang/kedip deterministik (PRNG per tokoh), anggukan mengikuti ritme bicara, squash & stretch ringan |
| Lip-sync | `core/anim/lipsync.ts` | Energi RMS per frame → buka/tutup; bentuk mulut = urutan vokal teks dipetakan ke suku kata audio. Tanpa audio: vokal teks disebar sepanjang durasi |
| Timeline | `core/anim/timeline.ts` | Durasi beat dari audio + jeda, scene = jumlah beat + pad, shot kamera per beat, ekspresi/reaksi/tatapan per tokoh, validasi rujukan |
| Lokasi | `core/anim/environment/office.ts` | Ruang kerja pejabat malam: meja, kursi direktur, rak buku, bendera, jendela kota, tanaman, lampu meja; 5 titik muncul; cahaya hangat + bayangan |
| Kamera | `core/anim/camera.ts` | `wide` (otomatis memuat semua tokoh), `medium`, `closeup` dengan ukuran bingkai yang memperhitungkan lebar 9:16; gerak `slow_zoom_in/out`, `shake` |
| Panggung | `core/anim/stage.ts` | Episode → lokasi + tokoh + kamera → gambar pada waktu t. Kode sama untuk pratinjau dan worker |
| Render | `core/render/*`, `core/anim/layer.ts` | Lapisan baru **`anim_scene`** di Render Spec (layar penuh, di atas segmen video, di bawah avatar & subtitle). Hanya executor browser |

## Hasil uji (Mac, Chrome headless, 17 Des 2026)

| Uji | Hasil |
|---|---|
| Determinisme | **IDENTIK**: 90 frame, 2 worker berurutan + 1 worker urutan acak (mundur/lompat), 0 beda, 90 frame unik |
| Render episode contoh 13,6 dtk 1080×1920 30 fps | **±7 dtk** (1,9–2,1× lebih cepat dari realtime), ±16–18 ms/frame, MP4 H.264 + AAC ±6 MB |
| Pratinjau 540×960 di worker | ±5–6 ms/frame |
| Unit test | 95/95 (12 baru: library, timeline, solver determinisme/overshoot/mentah, lip-sync, validasi `anim_scene`) |
| Regresi `e2e:render` | Lolos (SSIM min 0,974) |
| `tsc`, `eslint` | Bersih |

Kriteria gerbang #3 (render ≤ 2× durasi) **terpenuhi jauh**: render lebih cepat dari durasi videonya sendiri.

## Temuan & keputusan kecil selama F0

1. **Penataan posisi menentukan segalanya di 9:16.** Versi pertama menaruh Mbak Sari di depan Pak Bowo, sehingga saat menatapnya ia membelakangi kamera. Perbaikan: titik `samping_meja` (sejajar kedalaman), arah hadap "dicurangi" 50% ke kamera, dan kepala hanya menoleh 42% ke target (sisanya mata). Untuk F1: aturan penataan ini perlu dijadikan aturan bagi sutradara AI (hindari tokoh menatap ke belakang).
2. **Close-up 9:16 dibatasi lebar, bukan tinggi.** Bingkai sekarang dihitung dari kebutuhan lebar & tinggi relatif tinggi tokoh.
3. **Cahaya titik dekat wajah membuat kulit pucat kekuningan** pada toon shading. Lampu meja diturunkan menjadi aksen saja.
4. **Gestur tangan sering tertutup meja** saat tokoh di belakang meja. Gerak tangan perlu framing `medium` yang lebih tinggi atau tokoh berdiri di samping meja. Masuk daftar penataan F1.
5. **Suara contoh** memakai TTS macOS, bukan rekaman suara asli seperti tertulis di plan. Cukup untuk menguji lip-sync & durasi; nada tokoh dibedakan dengan `pitch_semitones`/`formant` VideoKit (Pak Bowo −5 semiton) di render. Pratinjau lab memutar suara mentah tanpa efek.

## Belum dikerjakan

- **Gerbang #1: penilaian Nandang** atas gaya & gerak (dan pilihan varian gaya → AS-D3 final).
- Pengukuran di laptop non-Mac.
- Overlay teks headline (masuk F1).
