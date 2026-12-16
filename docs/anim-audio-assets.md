# Pustaka audio Studio Animasi (SFX & BGM)

Status: F1, 17 Des 2026. Daftar id: `src/core/anim/audio/library.ts`.

## Asal & lisensi

Semua berkas di `public/anim-audio/` **disintesis dari nol** oleh `scripts/make-anim-audio.mjs`. Bahannya osilator
sinus/gergaji/kotak, derau berbenih, envelope, dan filter satu kutub. Tidak ada sampel, loop, atau preset pihak
ketiga, jadi tidak ada lisensi luar yang mengikat. Status hukumnya setara karya sendiri, bebas dipakai komersial
di channel.

Skripnya deterministik (PRNG berbenih): menjalankannya ulang menghasilkan sinyal yang sama. Encode AAC bisa sedikit
berbeda antarversi ffmpeg.

```bash
node scripts/make-anim-audio.mjs   # butuh ffmpeg di PATH; ±1 dtk; total ±0,8 MB
```

## Isi

| id | jenis | durasi | kegunaan |
|---|---|---|---|
| sfx_gebrak | SFX | 0,5 s | gebrak meja (marah) |
| sfx_kaget | SFX | 1,2 s | nada kejut dramatis |
| sfx_ketik | SFX | 1,6 s | mengetik |
| sfx_telepon | SFX | 2,0 s | dering telepon kantor |
| sfx_ketuk_pintu | SFX | 1,0 s | tiga ketukan |
| sfx_stempel | SFX | 0,4 s | stempel |
| sfx_kertas | SFX | 0,6 s | gemerisik kertas |
| sfx_ding | SFX | 1,0 s | bel/notifikasi/antrean |
| sfx_jangkrik | SFX | 2,0 s | hening canggung |
| sfx_whoosh | SFX | 0,45 s | transisi |
| sfx_badum | SFX | 1,1 s | ba-dum-tss |
| sfx_langkah | SFX | 1,2 s | langkah kaki |
| bgm_santai | BGM | 16 s loop | santai |
| bgm_jenaka | BGM | 16 s loop | jenaka/satire |
| bgm_tegang | BGM | 16 s loop | tegang/konflik |

## Mix

`src/core/anim/audio/tracks.ts` mengubah episode menjadi jalur audio render spec:

- **SFX**: track `voice` dengan gain `SFX_GAIN` × `volume` beat.
- **BGM**: track `background`. Di-loop sepanjang episode, fade in 0,4 s dan fade out 1,2 s, dengan gain `BGM_GAIN`.
  BGM ditekan (ducking) ke `BGM_DUCK_GAIN` setiap kali ada track `voice` (dialog maupun SFX).
- **Normalisasi**: hanya sekali, di mix akhir (`src/core/render/audio.ts` + `loudness.ts`), bukan per klip. Spec episode memakai `output.loudness = { target_lufs: -14, true_peak_db: -1 }` (`ANIM_LOUDNESS`). Langkahnya: mix diukur dulu (BS.1770), lalu dirender ulang dengan satu gain, lalu dilewatkan limiter lookahead 2 ms yang juga mendeteksi puncak antar-sampel. Gain naik dibatasi +24 dB.

Pratinjau di lab memutar SFX & BGM tanpa ducking. Ducking hanya ada di render akhir.

## Catatan kualitas

Hasil sintesis cukup untuk timing & uji pipeline, tapi "rasa" musiknya sederhana. Bila channel butuh kualitas
lebih, ganti per-id dengan rekaman sendiri atau aset berlisensi jelas. Id tetap sama, jadi episode tidak perlu
diubah. Catat sumber & lisensinya di tabel di atas.
