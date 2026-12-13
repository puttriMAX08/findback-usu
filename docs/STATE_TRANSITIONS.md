# Spesifikasi Status, Transisi, Progress, dan Riwayat — FindBack FASILKOM-TI

Dokumen ini menjadi acuan tunggal (*single source of truth*) yang diimplementasikan secara terpusat di [`backend/services/tracking.js`](../backend/services/tracking.js) dan [`backend/services/reportQueries.js`](../backend/services/reportQueries.js).

## 1. Pemisahan Lima Komponen Utama

| Komponen | Sumber Field API | Tanggung Jawab |
|---|---|---|
| Status Laporan | `item.tracking.reportStatus` | Kondisi proses laporan/barang saat ini |
| Progress Pengembalian | `item.tracking.progress` | Tahapan proses yang selesai, berlangsung, dilewati, atau ditahan |
| Status Penyimpanan | `item.tracking.custody` | Penanggung jawab fisik barang (terpisah dari status klaim) |
| Visibilitas Laporan | `item.tracking.visibility` | `Dipublikasikan`, `Disembunyikan`, `Diarsipkan`, `Dibatalkan` |
| Status & Tahapan Klaim | `claim.claimStatus`, `claim.claimSteps` | Perkembangan per pengaju klaim (tidak saling menimpa) |
| Riwayat Aktivitas | `item.tracking.timeline` | Linimasa kronologis terbaru-di-atas dengan filter publik/privat |

## 2. Status & Progress Laporan Kehilangan

Tahapan: `Dilaporkan → Pencarian → Verifikasi → Pengambilan → Selesai`

| Kode Status | Label | Kondisi Backend | Perilaku Progress |
|---|---|---|---|
| `searching` | Masih dicari | Aktif, tanpa klaim aktif pada temuan tertaut | `Dilaporkan (done)` → `Pencarian (current)` |
| `claiming` | Dalam proses klaim | Pelapor memiliki klaim `Menunggu` pada temuan tertaut | `Verifikasi (current)` |
| `awaiting_pickup` | Menunggu pengambilan | Pelapor memiliki klaim `Disetujui` pada temuan tertaut | `Pengambilan (current)` |
| `found` | Berhasil ditemukan | `returned === true` (via FindBack atau mandiri) | Jika mandiri: `Verifikasi` & `Pengambilan` bertanda `skipped` |
| `archived` | Diarsipkan | `inactive === true` | `Diarsipkan (held)` |
| `cancelled` | Laporan dibatalkan | `cancelled === true` | `Pencarian (failed)` |

## 3. Status & Progress Laporan Barang Temuan

Tahapan: `Dilaporkan → Tersedia → Verifikasi → Serah Terima → Selesai`

| Kode Status | Label | Kondisi Backend | Perilaku Progress |
|---|---|---|---|
| `available` | Tersedia | Aktif, belum ada klaim menunggu/disetujui | `Tersedia (current)` |
| `physical_check` | Perlu pemeriksaan | `physicalCheckRequired === true` | `Cek Fisik (held)` |
| `verifying` | Dalam verifikasi | Minimal 1 klaim `Menunggu`, bukan mediasi | `Verifikasi (current)` |
| `mediation` | Dalam mediasi | `arbitration === true` dan ada klaim `Menunggu` | `Mediasi Admin (held)` |
| `appeal_window` | Masa keberatan | Klaim `Disetujui` dengan `waitUntil > now` | `Masa Keberatan (held)` |
| `dispute` | Dalam sengketa | `handoverHeld === true` atau ada `claim.appeal` | `Sengketa / Tinjauan (held)` |
| `awaiting_pickup` | Menunggu pengambilan | Klaim `Disetujui` final (`!waitUntil`/`expired`), `!pickup` | `Serah Terima (current)` |
| `awaiting_confirm` | Menunggu konfirmasi | Pemilik telah `accept` (`pickup` ada), belum `handover` | `Menunggu Konfirmasi (current)` |
| `returned` | Dikembalikan | `returned === true` | Seluruh 5 tahap `done` |

## 4. Status Penyimpanan (`custody`)

- `with_finder` (*Disimpan penemu*): tanggung jawab masih di penemu.
- `pending_deposit` (*Menunggu penitipan*): permintaan penitipan dibuat, tanggung jawab **belum** berpindah sebelum petugas mengonfirmasi kode.
- `with_staff` (*Disimpan petugas*): tanggung jawab berpindah ke unit layanan fakultas; penemu tidak lagi berwenang memutus klaim.
- `handed_over` (*Telah diserahkan*): serah terima fisik selesai.

## 5. Pemisahan Privasi Riwayat

1. **Riwayat Publik (`scope: 'public'`)**: hanya menampilkan tonggak aman (laporan dibuat, diterima petugas, verifikasi berlangsung, dimoderasi, selesai). Tidak pernah menampilkan identitas pengaju, bukti, alasan penolakan pribadi, isi chat, atau kode pengambilan.
2. **Riwayat Privat (`scope: 'private'`)**: hanya disertakan backend untuk pihak yang terlibat sah (pelapor, penyimpan, pengaju terkait, atau Admin).
3. **Audit Log Internal (`audit_logs`)**: tabel permanen (*immutable*) untuk pengawasan Admin, tidak pernah menyimpan sandi, token, OTP, kode pengambilan, atau isi chat pribadi.
