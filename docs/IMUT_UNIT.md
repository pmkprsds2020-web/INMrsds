# Modul Indikator Mutu Unit (IMUT Unit) – INMrsds

Pengembangan bersifat **aditif**: modul lama (INM, IKP, Manajemen Risiko, Survey Budaya, Kepuasan, OPPE, UIMU), autentikasi, dan tabel lama tidak diubah.

## 1. Pemasangan
1. Supabase SQL Editor: jalankan `supabase/migration_imut_unit.sql` (aman diulang; hanya membuat objek `imut_*`).
2. Jalankan `supabase/seed_imut_unit.sql` (31 unit kerja, 97 indikator + versi 1; aman diulang; tidak menulis audit).
3. Admin: menu **Master Unit Kerja → Penugasan** untuk menugaskan pengguna ke unit (peran petugas / PJ mutu / kepala unit) dan memberi peran global (Komite Mutu, Direksi).
4. Berkas sumber spesifikasi: `scripts/imut-unit/build_spec.py` (membaca Excel → `specData.generated.ts`, `seed_imut_unit.sql`, `spec.json`).

## 2. Struktur database (12 tabel)
| Tabel | Isi |
|---|---|
| imut_unit_master | 31 unit kerja (grup A–G) |
| imut_unit_assignments | pengguna ↔ unit, peran petugas/pj_mutu/kepala_unit |
| imut_indicators | 97 indikator (kode, target, operator, spesifikasi form & rumus) |
| imut_indicator_versions | riwayat perubahan target/definisi |
| imut_measurements | satu per indikator-tahun-bulan; status alur; snapshot target |
| imut_measurement_details | baris data per kejadian; `row_hash` pencegah duplikat |
| imut_monthly_summaries | hasil hitung bulanan (pembilang/penyebut/nilai/status) |
| imut_verifications | log alur persetujuan (hanya via RPC) |
| imut_analysis | analisis & evaluasi bulanan/triwulan/tahunan |
| imut_follow_ups | RTL (PDSA) |
| imut_evaluations | evaluasi RTL |
| imut_audit_logs | jejak audit (dibaca Komite/Admin saja) |

Alur status: Draft → Diajukan → Menunggu verifikasi → Perlu revisi → Disetujui → Dikunci. Perubahan status hanya lewat RPC `imut_transition_measurement` (submit, pj_check, head_verify, return, committee_return, lock, unlock). Buka kunci: khusus admin, wajib alasan, kembali ke *Perlu revisi*. Detail hanya dapat diubah saat Draft/Perlu revisi.

## 3. Hak akses
| Peran | Lihat | Input/ubah data | Verifikasi | Master & kunci |
|---|---|---|---|---|
| Petugas/Kepala/PJ unit | unitnya | unitnya (Draft/Revisi) | PJ: cek; Kepala: verifikasi | – |
| Komite Mutu | semua | – | kembalikan, kunci | ubah master indikator, analisis |
| Direksi | semua | – (baca saja) | – | – |
| Admin | semua | semua | semua, buka kunci | semua, kelola unit/penugasan |

Peran global disimpan di `profiles.imut_roles` dan hanya admin yang dapat mengubahnya (trigger `imut_guard_profile_roles`).

## 4. Panduan pengguna singkat
1. **Input Data Indikator**: pilih unit, indikator, tahun, bulan → *Tambah baris* (form mengikuti lembar Excel; kolom terhitung otomatis) atau *Impor Excel* (pratinjau valid/error/duplikat). Baris yang dikecualikan tidak masuk perhitungan.
2. Klik **Ajukan** → PJ mutu cek → Kepala unit verifikasi → Komite mengunci. Pengembalian wajib disertai catatan.
3. **Monitoring** bulanan/tahunan (TW dan YTD), **Dashboard**, **Analisis & Evaluasi**, **RTL** (PDSA), **Laporan** (Excel/PDF).
Perhitungan selalu agregat pembilang/penyebut, tidak merata-ratakan persentase bulanan.

## 5. Hasil pengujian
- Mesin hitung vs Excel (LibreOffice recalculation), 97 indikator, 3 seed acak: 0 selisih (bulanan, YTD, status).
- Uji DB (Postgres 16 uji): migrasi + seed dijalankan 2×; RLS/alur kerja 48 lulus/0 gagal.
- Round-trip DB: 1164 pengukuran, ±5.200 baris ke tabel nyata (trigger aktif), dibaca balik, dihitung ulang: 97/97 cocok pada seed 7, 11, 23.
- Uji impor: 5273 baris dibaca persis sama dengan sumber; 136 baris ditolak validasi karena data dummy acak berisi jam selesai < jam mulai (perilaku validasi yang benar).
- `tsc`: 0 galat baru (26 galat pra-ada identik dengan repo asli); `next build` sukses.
- Belum diuji: Supabase sungguhan dan UI di peramban.

## 6. Hal yang perlu keputusan/konfirmasi
PD-17 target belum ditetapkan; PD-07/PD-10 periode pembanding; SU-06 metode rata-rata; SU-16 durasi manual; Kamar Operasi tidak dipetakan otomatis ke akun lama; penamaan "Pendukung Pelayanan (Pusdatin)"; salah ketik judul Excel dipertahankan apa adanya; kebijakan `profiles_update_own_or_admin` pra-ada memungkinkan pengguna mengubah `role` miliknya (tidak diubah; disarankan ditinjau); PM-02: SUMIFS Excel menghitung pembilang pada baris eksklusi, mesin tidak.
