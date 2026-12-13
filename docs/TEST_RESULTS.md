# Hasil Pengujian Sistem & Exception Flow — FindBack FASILKOM-TI

Tanggal eksekusi: **13 Desember 2026**
Perintah pengujian: `npm test` (`node --test backend/tests/store.test.js backend/tests/admin.test.js backend/tests/chat_notifications.test.js backend/tests/e2e_exceptions.test.js`) dan `npm run build`.

## 1. Ringkasan Eksekusi Aktual

| Jenis Pengujian | Hasil | Durasi |
|---|---|---|
| Production Build (`vite build`) | **PASS** (0 error) | 847 ms |
| Backend Unit, Integration, Security & E2E (`npm test`) | **PASS (34/34)**, 0 fail | 17,46 s |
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
| **VIS-01** | Verifikasi tampilan langsung lintas viewport di Chrome | — | **NOT TESTED** | Lingkungan lokal belum mengaktifkan `chrome://inspect/#remote-debugging`. |
