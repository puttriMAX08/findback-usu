# FindBack Fasilkom-TI

Prototipe barang hilang dan temuan kampus. React dan Express berjalan dalam satu proses lokal. Setiap proses memulai enam laporan contoh dan akun demo baru. Seluruh perubahan tersimpan di RAM selama proses berjalan.

## Menjalankan demo

Gunakan Node.js 20 atau lebih baru. Jalankan `npm install` setelah mengunduh proyek, lalu `npm run dev`. Buka alamat lokal yang ditampilkan Vite. Untuk mencoba hasil build, jalankan `npm run build` lalu `npm start` dan buka http://127.0.0.1:3000. Gunakan satu proses untuk seluruh peserta simulasi agar mereka berbagi data yang sama.

## Skenario presentasi

1. Buka halaman Masuk di tiga tab. Pilih Nia, Ari, dan Satpam di tab masing-masing. Identitas sesi berlaku per tab.
2. Sebagai Nia, buka **Kunci motor Honda**. Ajukan klaim dan jelaskan tanda khusus. Sebagai Ari, buka barang yang sama untuk membaca bukti dan meminta keterangan lewat chat.
3. Untuk menguji perpindahan tanggung jawab, pilih **Titipkan ke petugas** sebagai Ari. Di dasbor Satpam, masukkan kode dari Ari setelah kunci diterima. Setelah itu Satpam menangani verifikasi.
4. Untuk menguji klaim bersaing, gunakan Bima di tab baru dan ajukan klaim atas kunci sebelum Nia mengonfirmasi penerimaan fisik. Buka akun Admin untuk membandingkan berkas. Admin harus mencatat alasan pada tiap keputusan. Jika semua bukti lemah, semua klaim bisa ditolak.
5. Pengaju yang ditolak dapat menyampaikan satu keberatan sebelum penerimaan fisik. Jika ada pesaing yang ditolak, server menahan serah terima dua menit setelah persetujuan. Durasi singkat ini dipilih untuk demonstrasi kelas. Keberatan yang diterima sistem membuka peninjauan kembali.
6. Setelah klaim disetujui dan barang diperiksa serta diterima secara langsung, pemilik mengonfirmasi di akunnya. Penyimpan memasukkan kode dari pemilik di akun terpisah. Lima percobaan salah mengunci kode. Hanya pemilik yang dapat memperbaruinya. Riwayat mencatat pengembalian dan penemu mendapatkan notifikasi.

Publik dapat melihat laporan dan riwayat umum. Bukti dan percakapan dapat dibaca pengaju terkait, penyimpan, serta admin yang menangani mediasi. Ciri rahasia penemu hanya tampil kepada penyimpan dan mediator. Gunakan identitas, gambar, dan bukti fiktif karena pemilih akun demo sengaja terbuka. Pemeriksaan fisik dan penilaian bukti tetap dilakukan manusia.

## Pengujian

`npm test` memeriksa aturan transaksi, perpindahan akses, penanganan klaim bersaing, keberatan, pertukaran kode dan endpoint HTTP Express. `npm run build` menyusun frontend untuk penyajian lokal.
