# FindBack Fasilkom-TI

Prototipe barang hilang dan temuan kampus. React menyajikan antarmuka, sedangkan Express menangani autentikasi, pencarian, dan transaksi. Setiap proses server memulai enam laporan contoh dan akun demo baru. Seluruh perubahan tersimpan di RAM selama proses berjalan.

## Menjalankan demo

Gunakan Node.js 20.12 atau lebih baru. Jalankan `npm install` setelah mengunduh proyek, lalu `npm run dev`. Buka alamat lokal yang ditampilkan Vite. Untuk mencoba hasil build, jalankan `npm run build` lalu `npm start` dan buka http://127.0.0.1:3000. Gunakan satu proses untuk seluruh peserta simulasi agar mereka berbagi data yang sama.

## Struktur proyek

| Folder | Isi |
| --- | --- |
| `backend/` | Aplikasi Express dengan konfigurasi, controller, middleware, rute, skema, layanan, dan utilitas |
| `src/` | Aset ilustrasi, komponen React, konfigurasi API, hooks, dan halaman |
| `public/foto/` | Foto barang dummy yang dirujuk oleh API |

Skema awal PostgreSQL, daftar endpoint, dan langkah integrasi penyimpanan dijelaskan di [dokumentasi backend](backend/README.md).

## Akun untuk pengujian lokal

Semua peran memakai formulir Masuk. Mahasiswa dapat menggunakan NIM atau email. Petugas dan admin menggunakan email.

| Akun | NIM | Email | Kata sandi |
|---|---|---|---|
| Ari | 241401001 | ari@findback.test | `Kampus-ari-26` |
| Nia | 241401002 | nia@findback.test | `Kampus-nia-26` |
| Bima | 241401003 | bima@findback.test | `Kampus-bima-26` |
| Satpam | — | satpam@findback.test | `Kampus-satpam-26` |
| Petugas Kebersihan | — | kebersihan@findback.test | `Kampus-kebersihan-26` |
| Admin | — | admin@findback.test | `Kampus-admin-26` |

Akun Petugas Kebersihan menunggu persetujuan melalui dasbor admin. Untuk melihat dua sisi transaksi, masuk dengan akun berbeda di tab terpisah. Gunakan data fiktif untuk percobaan lokal.

## Skenario presentasi

1. Buka halaman Masuk di tiga tab. Masuk menggunakan kredensial Nia, Ari, dan Satpam di tab masing-masing. Identitas sesi berlaku per tab.
2. Sebagai Nia, buka **Kunci motor Honda**. Ajukan klaim dan jelaskan tanda khusus. Sebagai Ari, buka barang yang sama untuk membaca bukti dan meminta keterangan lewat chat.
3. Untuk menguji perpindahan tanggung jawab, pilih **Titipkan ke petugas** sebagai Ari. Di dasbor Satpam, masukkan kode dari Ari setelah kunci diterima. Setelah itu Satpam menangani verifikasi.
4. Untuk menguji klaim bersaing, gunakan Bima di tab baru dan ajukan klaim atas kunci sebelum Nia mengonfirmasi penerimaan fisik. Buka akun Admin untuk membandingkan berkas. Admin harus mencatat alasan pada tiap keputusan. Jika semua bukti lemah, semua klaim bisa ditolak.
5. Pengaju yang ditolak dapat menyampaikan satu keberatan sebelum penerimaan fisik. Jika ada pesaing yang ditolak, server menahan serah terima dua menit setelah persetujuan. Durasi singkat ini dipilih untuk demonstrasi kelas. Keberatan yang diterima sistem membuka peninjauan kembali.
6. Setelah klaim disetujui dan barang diperiksa serta diterima secara langsung, pemilik mengonfirmasi di akunnya. Penyimpan memasukkan kode dari pemilik di akun terpisah. Lima percobaan salah mengunci kode. Hanya pemilik yang dapat memperbaruinya. Riwayat mencatat pengembalian dan penemu mendapatkan notifikasi.

Publik dapat melihat laporan dan riwayat umum. Bukti dan percakapan dapat dibaca pengaju terkait, penyimpan, serta admin yang menangani mediasi. Ciri rahasia penemu hanya tampil kepada penyimpan dan mediator. Gunakan identitas, gambar, dan bukti fiktif. Pemeriksaan fisik dan penilaian bukti tetap dilakukan manusia.

## Skenario dan entitas

| Entitas | Di mana dapat diperiksa |
|---|---|
| Pengguna dan layanan kampus | Akun mahasiswa, petugas, dan admin. Petugas dapat mengirim laporan pribadi dan mengajukan klaim atas barang yang memenuhi syarat. Pos satpam dan layanan kebersihan memiliki lokasi penyimpanan awal. |
| Laporan | Beranda memisahkan laporan aktif dan arsip. Temuan dapat ditautkan ke laporan kehilangan. Notifikasi menampilkan alasan rekomendasi. |
| Penitipan | Kode dikonfirmasi oleh petugas tujuan saat menerima barang. Lokasi simpan dapat diperbarui dari detail inventaris. |
| Klaim dan chat | Setiap klaim memiliki bukti, keputusan, dan percakapan privat. Jika petugas sudah menjadi pengaju, penemu harus memilih petugas lain untuk penitipan. |
| Pengembalian | Pemilik dan penyimpan mengonfirmasi lewat akun masing-masing. Jika penerima adalah pelapor kehilangan yang tertaut, kedua laporan ditutup bersama. |
| Pengaduan | Dari detail temuan di arsip, pengguna dapat mengirim pengaduan privat. Admin mencatat hasil pemeriksaan dan tindak lanjut. Pengadu dapat membaca hasilnya dari notifikasi. |
| Notifikasi dan riwayat aktivitas | Pengingat dan kabar pribadi ada di Notifikasi. Perubahan status umum ada di Riwayat barang, sedangkan alasan keputusan klaim tersedia pada berkas terkait. |

Laporan kehilangan mendapat pengingat setelah 7 dan 14 hari tanpa pembaruan. Pada hari ke-30 laporan masuk arsip bila tidak ada transaksi terkait yang aktif. Pelapor dapat memilih **Masih dicari**, mengaktifkan kembali laporan yang tidak aktif, atau mengonfirmasi barang sudah ditemukan. Barang fisik dalam inventaris tetap tercatat sampai dikembalikan.

Rekomendasi memakai kemiripan kata pada nama dan deskripsi publik (maksimal 30 poin), kategori (25), warna (20), lokasi (15), dan selisih tanggal (10). Lokasi yang sama mendapat 15 poin dan area yang sama mendapat 10. Tanggal yang sama mendapat 10 poin, turun dua poin per hari hingga selisih tiga hari. Halaman Notifikasi menampilkan rekomendasi mulai 40%, diurutkan berdasarkan skor. Notifikasi otomatis dikirim mulai 60%, sekali per pasangan laporan kehilangan dan temuan. Temuan yang ditautkan langsung memakai pemberitahuan penautan yang sudah ada.

Klaim yang menunggu keputusan mendapat pengingat pada 24 dan 48 jam, lalu masuk ke admin pada 72 jam. Server memeriksa tenggat ketika halaman mengambil data atau transaksi berlangsung. Jika beberapa tenggat terlewati sekaligus, server mengambil tindakan terbaru satu kali. Pada demo, umur aktivitas enam laporan awal dihitung sejak server dimulai. Pengujian memajukan waktu simulasi untuk memeriksa tenggat.

## Pengujian

`npm test` memeriksa aturan transaksi, perpindahan akses, penanganan klaim bersaing, keberatan, pertukaran kode dan endpoint HTTP Express. `npm run build` menyusun frontend untuk penyajian lokal.
