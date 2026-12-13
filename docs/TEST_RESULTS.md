# Hasil Pengujian Sistem & Exception Flow — FindBack FASILKOM-TI

## Audit PostgreSQL dan browser, 13 Desember 2026

`npm test` menjalankan regresi in-memory dan [pengujian HTTP dengan `pgStore.js`](../backend/tests/pg_custody.test.js). Pengujian PostgreSQL memakai PGlite terisolasi, menjalankan migrasi dan seed, lalu memulai ulang API dan membuka kembali salinan data dari database uji. Pengujian browser memakai Edge dan database PostgreSQL lokal yang terpisah.

Hasil akhir audit ini adalah 49 dari 49 tes lulus, build produksi berhasil, dan skenario Edge di bawah lulus.

| Area | Skenario PostgreSQL melalui HTTP |
|---|---|
| Pelaporan dan pencocokan | Pendaftaran dan persetujuan akun, publikasi, pencocokan, arsip, aktivasi kembali, penutupan mandiri, pembatalan, dan persistensi rekomendasi yang diabaikan |
| Penitipan dan inventaris | Penolakan dengan alasan, pengiriman ulang permintaan awal, kode baru, pembatalan, kode salah dan kedaluwarsa, penerimaan, lokasi simpan aktual, notifikasi perpindahan, akses pihak lain dan penemu lama |
| Pemeriksaan fisik | Pemeriksaan tanpa klaim, data kondisi dan identitas pemeriksa, insiden rusak dan hilang, penahanan, notifikasi admin, serta pemeriksaan ulang sebelum penahanan dicabut |
| Klaim dan mediasi | Pengaitan ulang dengan laporan kehilangan, batas akses lintas pengguna, pengingat 24/48 jam, eskalasi 72 jam, klaim bersaing, keberatan, pembatalan, dan komunikasi kasus per peserta |
| Serah terima dan pengaduan | Konfirmasi satu pihak, kode kedaluwarsa, kode terkunci setelah lima percobaan, penerbitan ulang, restart sebelum konfirmasi kedua, penutupan laporan milik penerima, serta penyelesaian pengaduan |
| Profil dan pemulihan | Profil tampilan, persetujuan perubahan data, permintaan akun setelah restart, token pemulihan sekali pakai, pencabutan sesi, dan perubahan sandi |

Di Edge, pengujian mencakup penolakan dan penerimaan penitipan, penyimpanan pemeriksaan fisik tanpa klaim, tujuan tombol **Hubungi Penemu**, hilangnya tindakan edit untuk penemu, dan serah terima dua pihak hingga status tetap benar setelah halaman dimuat ulang.

Dokumen flowchart bernomor 4.1–4.5 tidak tersedia di repo. Matriks di atas mengikuti skenario pada [spesifikasi transisi](STATE_TRANSITIONS.md), [alur pengecualian](EXCEPTION_FLOWS.md), dan [pencocokan laporan](MATCHING_AND_LINKING.md). Pemeriksaan ini memakai database terisolasi dan belum menjalankan migrasi pada Neon.

## Catatan pengujian sebelum sinkronisasi PostgreSQL

Tanggal eksekusi: **13 Desember 2026**
Perintah pengujian: `npm test` (`node --test backend/tests/store.test.js backend/tests/admin.test.js backend/tests/chat_notifications.test.js backend/tests/e2e_exceptions.test.js backend/tests/accounts_nonwa.test.js backend/tests/matching_resolution.test.js backend/tests/resolution_conditionals.test.js backend/tests/mediation_case_comm.test.js`) dan `npm run build`.

## 1. Ringkasan Eksekusi Aktual

| Jenis Pengujian | Hasil | Durasi |
|---|---|---|
| Production Build (`vite build`) | **PASS** (0 error) | 885 ms |
| Backend Unit, Integration, Security & E2E (`npm test`) | **PASS (48/48)**, 0 fail | ~18 s |
| Visual Browser QA (Chrome DevTools otomatis) | **NOT TESTED** | Chrome Remote Debugging tidak aktif (`DevToolsActivePort` ENOENT) |

## 2. Matriks Pengujian E2E Kritis (`E2E-01` s.d. `E2E-10`)

| Test ID | Skenario | File Pengujian | Status | Catatan / Perbaikan |
|---|---|---|---|---|
| **E2E-01** | Persaingan klaim, keputusan sementara, masa keberatan, keberatan, penahanan serah terima, dan keputusan final | `e2e_exceptions.test.js` | **PASS** | Penemu ditolak memutus sepihak (`403`); accept diblokir saat masa keberatan & sengketa (`409`). |
| **E2E-02** | Penemu tidak merespons -> pengingat 24/48j & eskalasi 72j ke Admin tanpa auto-approve | `e2e_exceptions.test.js` & `store.test.js` | **PASS** | Klaim tetap `Menunggu` dan masuk `arbitration = true` setelah 72 jam. |
| **E2E-03** | Penitipan saat klaim aktif, penolakan penitipan (`CST-02`), dan perpindahan kewenangan ke petugas | `e2e_exceptions.test.js` | **PASS** | Penemu ditolak (`403`) memutus klaim pasca-titip; petugas berwenang memutus. |
| **E2E-04** | Sengketa setelah kode pengambilan terbit + kode kedaluwarsa (`HND-05`) & `renew` | `e2e_exceptions.test.js` | **PASS** | Kode lama mati permanen pasca-hold; kode kedaluwarsa ditolak (`409`) hingga `renew`. |
| **E2E-05** | Konfirmasi pengembalian tidak lengkap (hanya pemilik `accept`) | `e2e_exceptions.test.js` | **PASS** | Status `awaiting_confirm`, `returned === false` hingga penyerah verifikasi kode. |
| **E2E-06** | Pengaduan pasca-pengembalian selesai | `e2e_exceptions.test.js` & `store.test.js` | **PASS** | Klaim biasa ditolak (`409`); pengaduan tercatat tanpa menghapus `returned === true`. |
| **E2E-07** | Privasi Chat (akses pihak lain, larangan Admin tanpa kasus, CBAC read-only, pencabutan akses) | `admin.test.js` & `e2e_exceptions.test.js` | **PASS** | Admin ditolak baca/tulis tanpa CBAC (`403`); lampiran terlindungi; audit log tercatat. |
| **E2E-08** | Laporan hilang lama diarsipkan tanpa dianggap ditemukan; barang temuan lama tidak auto-returned | `e2e_exceptions.test.js` & `store.test.js` | **PASS** | Bug `returned` undefined di `reportQueries.js` ditemukan dan diperbaiki. |
| **E2E-09** | Pencegahan persetujuan klaim ganda & pembatalan klaim oleh pengaju (`cancel-claim`) | `e2e_exceptions.test.js` | **PASS** | Persetujuan ditolak (`409`) jika masih ada pesaing aktif; `cancel-claim` tercatat aman. |
| **E2E-10** | Persistensi state lintas restart store & konsistensi privasi/arsip | `e2e_exceptions.test.js` | **PASS** | Status arsip, riwayat, dan pembatasan CBAC tetap konsisten setelah inisialisasi ulang store. |
| **CHAT-01** | Agregasi notifikasi pesan anti-spam, idempotensi `requestId`, read-sync, dan deep link | `chat_notifications.test.js` | **PASS** | 3 pesan berturut-turut menghasilkan 1 entri notifikasi; *Tandai semua dibaca* tidak mengubah unread chat. |
| **TRK-01** | Pemisahan status laporan, custody, jalur *ditemukan mandiri* (`skipped`), dan filter timeline publik | `chat_notifications.test.js` | **PASS** | Catatan pengaduan privat tidak bocor ke pengunjung publik. |
| **ACC-01** | Registrasi non-WA, verifikasi Admin (`NEEDS_REVISION`), pembatasan akun belum aktif, profil aman, & pemulihan akun | `accounts_nonwa.test.js` | **PASS** | OTP & notifikasi otomatis WA nonaktif; seluruh pemberitahuan lewat notifikasi internal website. |
| **MTC-01..29** | Algoritma sinonim (`KTM`/`HP`), dismiss/restore rekomendasi, pengaitan klaim (`linkedLostId`), persaingan klaim, koreksi `link-lost`, & resolusi atomik dua laporan pasca-handover | `matching_resolution.test.js` | **PASS** | Hanya laporan kehilangan milik pemenang yang diselesaikan; laporan kalah tetap `Dicari`; lintas-user ditolak (`403`); konflik klaim aktif ganda ditolak (`409`). |
| **RES-01..15** | Pemisahan metode penyelesaian (`self_found`, `findback_return`, `cancelled`, `archived_inactive`), validasi `complain` backend+frontend, progress tracker adaptif, & `capabilities` terpusat | `resolution_conditionals.test.js` | **PASS** | `complain` ditolak (`409`) pada barang ditemukan mandiri, dibatalkan, diarsipkan, dan klaim ditolak/dibatalkan; handover diblokir selama masa keberatan & sengketa. |
| **MED-01..02** | Keputusan mediasi atomik (`approve_one`, `reject_all`, `continue_review`), deteksi versi basi/alasan kosong, komunikasi kasus 2-arah Admin↔Pengguna (+ lampiran foto), isolasi privasi pesaing, & catatan internal Admin | `mediation_case_comm.test.js` | **PASS** | 1 keputusan atomik tanpa deadlock; komunikasi kasus bekerja tanpa akses chat privat CBAC; catatan internal & jawaban pesaing terisolasi penuh (`403` untuk pihak luar). |
| **VIS-01** | Verifikasi tampilan langsung lintas viewport di Chrome | — | **NOT TESTED** | Lingkungan lokal belum mengaktifkan `chrome://inspect/#remote-debugging`. |
