# Exception Flows, Alternative Flows & Security Governance — FindBack FASILKOM-TI

Dokumen ini mencatat hasil audit dan mekanisme penanganan kondisi tidak normal (*exception flows*) pada FindBack FASILKOM-TI berdasarkan 5 prinsip: **Pencegahan, Deteksi, Penanganan, Pemulihan, dan Pertanggungjawaban**.

## 1. Perbaikan P0 & P1 yang Ditemukan & Ditutup pada Audit Ini

| Prioritas | Temuan Sebelum Perbaikan | Perbaikan yang Diterapkan |
|---|---|---|
| **P0** | Field `returned` tidak terekspos pada objek `view()` di `reportQueries.js`, berpotensi membuat tampilan selesai/arsip tidak sinkron pada frontend. | Menambahkan `returned: !!i.returned` secara eksplisit di `backend/services/reportQueries.js`. |
| **P0** | Kode pengambilan (`pickup`) belum memvalidasi masa berlaku (`pickupCodeTtlHours`) saat `handover` dan `renew`. | Menambahkan `expiresAt` berbasis `settings.pickupCodeTtlHours`, menolak kode kedaluwarsa di `handover`, dan mengizinkan `renew` saat kode terkunci (≥5 salah) atau kedaluwarsa. |
| **P0** | Petugas belum memiliki aksi penolakan penitipan fisik (`reject-deposit`) bila barang yang dibawa penemu tidak sesuai laporan. | Menambahkan `action === 'reject-deposit'` khusus petugas tujuan (`i.target === u.id`), mempertahankan tanggung jawab di penemu, mencatat riwayat & audit log, serta memberi notifikasi. |
| **P1** | Pengaju klaim belum dapat membatalkan klaimnya sendiri (`cancel-claim`) saat masih menunggu verifikasi. | Menambahkan `action === 'cancel-claim'` dengan status `Dibatalkan` (riwayat tetap tersimpan) serta tombol pembatalan berkonfirmasi pada halaman Detail Klaim. |
| **P1** | Pengaju klaim aktif belum otomatis diberi tahu saat barang dititipkan ke petugas (`CST-06`). | Memperbarui `action === 'receive'` agar memberi notifikasi kepada seluruh pengaju klaim `Menunggu` dan penanya chat aktif terkait perpindahan penanggung jawab ke petugas. |

## 2. Matriks Penanganan Exception Flow Utama

| Kategori | Kondisi | Penanganan Backend | Pemulihan |
|---|---|---|---|
| **Pelaporan** | Laporan hilang tidak aktif > 30 hari | Pengingat hari ke-7 & 14, arsip hari ke-30 (tanpa mengubah menjadi ditemukan); diblokir jika ada transaksi aktif. | Pelapor dapat klik *Aktifkan kembali* (`still-lost`). |
| **Pelaporan** | Ditemukan mandiri (`found-elsewhere`) | Ditutup sebagai selesai mandiri; tahap *Verifikasi* & *Pengambilan* bertanda `skipped` (tanpa riwayat fiktif). | Riwayat tetap tersimpan untuk rujukan. |
| **Penitipan** | Penitipan ditolak petugas (`reject-deposit`) atau dibatalkan | Tanggung jawab fisik tetap pada penemu (`with_finder`). | Penemu dapat mengajukan penitipan ulang dengan kode baru. |
| **Penitipan** | Penemu mencoba memutus klaim setelah diterima petugas | Ditolak backend (`403 Forbidden`). | Petugas unit layanan fakultas melanjutkan verifikasi. |
| **Klaim** | Persaingan klaim (>1 pengaju) | Otomatis masuk `arbitration = true`; penemu/petugas tidak bisa memutus sepihak. | Admin memeriksa bukti tiap pengaju, memutus dengan alasan wajib, atau menolak semua (`reject-all-claims`). |
| **Klaim** | Dua persetujuan klaim sekaligus / konflik versi | Optimistic concurrency (`version`) + validasi tunggal: persetujuan ditolak (`409`) jika ada klaim pesaing belum ditolak/dibatalkan. | Hanya satu klaim dapat memperoleh persetujuan aktif. |
| **SLA** | Penemu/petugas tidak merespons | Pengingat 24 jam & 48 jam, eskalasi otomatis ke Admin pada 72 jam — **tidak pernah auto-approve**. | Admin mengambil alih mediasi atau menandai cek fisik. |
| **Sengketa** | Keberatan atau penahanan (`hold-handover`) pasca kode terbit | Kode lama langsung dibatalkan (`pickup = null`); `handover` ditolak (`409`); progress menjadi `held`. | Setelah `release-handover`, pemilik sah menerbitkan kode baru via `accept`. |
| **Serah Terima** | Konfirmasi hanya satu pihak (`accept` tanpa `handover`) | Status `awaiting_confirm`; barang belum dinyatakan `returned`. | Menunggu konfirmasi kode pihak penyerah atau eskalasi pengaduan. |
| **Pasca-Selesai** | Pengguna lain mengklaim barang sudah dikembalikan | Klaim biasa ditolak (`409`); tersedia `complain` (`salah_pengembalian`) tanpa menghapus fakta pernah dikembalikan. | Admin mencatat pemeriksaan dan penyelesaian insiden. |
| **Privasi Chat** | Admin mencoba baca/tulis chat privat tanpa kasus | Ditolak backend (`403`) dan dicatat di `audit_logs` (`denied`). | Akses baca sementara read-only hanya lewat CBAC (`grantChatAccess`) dengan notifikasi ke pengguna dan pencabutan otomatis saat kasus selesai. |

## 3. Asumsi & Keterbatasan yang Didokumentasikan
- **Single-Admin Review**: Bila pada instansi hanya tersedia 1 akun Admin aktif, peninjauan keberatan tetap diizinkan dengan pencatatan alasan wajib pada `audit_logs` (direkomendasikan minimal 2 akun Admin aktif pada lingkungan produksi agar peninjau keberatan berbeda dari pemutus awal).
- **Sinkronisasi PostgreSQL**: `pgStore.js` menangani `reject-deposit`, `cancel-claim`, `link-lost`, dan `staff-physical-check`. Migrasi `010_custody_transactions.sql` menyimpan riwayat penolakan, hasil pemeriksaan fisik, hubungan klaim, dan masa berlaku kode. Migrasi `011_persist_workflow_requests.sql` menyimpan permintaan akun serta rekomendasi yang diabaikan.
