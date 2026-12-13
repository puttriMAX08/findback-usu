# Sistem Pencocokan, Pengaitan Klaim, dan Penyelesaian Laporan — FindBack FASILKOM-TI

Dokumen ini merangkum aturan bisnis dan konfigurasi algoritma pencocokan barang hilang–temuan, pengaitan laporan kehilangan pada klaim, serta penyelesaian laporan ganda secara atomik.

## 1. Pemisahan Lima Proses Utama

| Proses | Tanggung Jawab | Aturan Utama |
|---|---|---|
| **Pencocokan** | Menghasilkan rekomendasi berdasarkan kemiripan informasi | Bukan bukti kepemilikan dan tidak pernah menyetujui klaim secara otomatis. |
| **Pengaitan (`linkedLostId`)** | Menghubungkan laporan kehilangan milik pengaju ke pengajuan klaim | Opsional; divalidasi di backend (milik pengaju, status aktif, maks. 1 klaim aktif per laporan hilang). |
| **Verifikasi Kepemilikan** | Memeriksa bukti independen pengaju | Dilakukan oleh penemu/petugas (atau Admin saat mediasi persaingan klaim/keberatan). |
| **Serah Terima** | Konfirmasi fisik dua pihak dengan kode pengambilan 6 digit | Kode hanya untuk pemilik sah, sekali pakai, memiliki masa berlaku. |
| **Penyelesaian Laporan** | Menandai laporan selesai | Hanya terjadi saat serah terima berhasil (`handover`) atau konfirmasi *ditemukan mandiri* (`found-elsewhere`). |

## 2. Konfigurasi Algoritma Pencocokan (`backend/services/lifecycle.js`)

Bobot terpusat di `MATCH_WEIGHTS`:

| Atribut | Bobot | Keterangan |
|---|---:|---|
| Kategori barang (`cat`) | 25% | Harus cocok secara terstruktur. |
| Nama barang (`name`) | 20% | Dice-coefficient kata setelah normalisasi sinonim. |
| Warna (`color`) | 20% | Perbandingan warna ternormalisasi. |
| Lokasi (`locationExact` / `locationArea`) | 15% / 10% | Cocok persis (15%) atau satu area kampus (10%). |
| Deskripsi umum (`desc`) | 10% | Kemiripan kata kunci non-stopword. |
| Tanggal kejadian (`dateMax`) | 10% | Mempertimbangkan jarak waktu wajar tanpa menolak temuan yang dilaporkan lebih awal. |

Normalisasi sinonim yang diterapkan:
- `kartu tanda mahasiswa` → `ktm`
- `handphone` / `ponsel` / `smartphone` → `hp`
- `notebook` → `laptop`
- `power bank` → `powerbank`
- `surat tanda nomor kendaraan` → `stnk`

Ambang batas (`MATCH_THRESHOLDS` & `matchTier(score)`):
- **80–100%**: *Kemiripan tinggi*
- **60–79%**: *Berpotensi cocok* (memicu notifikasi internal satu kali)
- **40–59%**: *Kemiripan rendah* (tampil sebagai rekomendasi)
- **< 40%**: *Tidak diprioritaskan*

Barang yang dikecualikan dari rekomendasi: sudah dikembalikan/diarsipkan, dibatalkan, disembunyikan dari publik, sedang dibatasi klaim (`claimsRestricted`), atau ditandai perlu pemeriksaan fisik (`physicalCheckRequired`).

## 3. Pengaitan Klaim dan Penyelesaian Atomik

- Pengaju dapat memilih laporan kehilangan aktif miliknya saat mengajukan klaim (`POST /api/items/:id/claim` dengan `linkedLostId`) atau melanjutkan tanpa mengaitkan laporan kehilangan.
- Sebelum keputusan final (`state === 'Menunggu'` dan belum ada kode pengambilan), pengaju dapat menambahkan/mengubah/melepas keterkaitan melalui `POST /api/items/:id/link-lost`.
- Laporan kehilangan yang masih memiliki klaim aktif terhubung tidak dapat ditutup secara sepihak via `found-elsewhere` (`409`).
- Saat `handover` selesai:
  1. Laporan temuan berubah menjadi `Dikembalikan` (`returned = true`).
  2. Hanya laporan kehilangan milik **pemenang klaim** (`claim.linkedLostId` atau `item.linkedLost` dengan `lost.author === claim.actor`) yang otomatis berubah menjadi `Sudah ditemukan` (`returned = true`).
  3. Laporan kehilangan milik pengaju lain yang kalah klaim tetap aktif (`Dicari`).
