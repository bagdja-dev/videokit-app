// F0 → F1: lokasi kini dibangun dari data (build.ts + catalog.ts). Berkas ini tinggal penerus ekspor agar
// rujukan lama tetap jalan; aman dihapus setelah semua impor pindah ke './build'.
export { createEnvironment, resolveLocation, type Environment, type Spawn } from './build';
