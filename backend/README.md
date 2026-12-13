# Backend FindBack

Express melayani API melalui prefix `/api`. Jalankan perintah dari folder utama proyek.

- `npm run dev` memulai Vite dan memasang API pada alamat yang sama.
- `npm run build` lalu `npm start` menyajikan hasil build dan API melalui Express.
- `npm test` menjalankan pengujian layanan dan HTTP.
- Pengaturan opsional untuk `npm start` tersedia di `.env.example`. Salin ke `.env` di folder backend untuk mengubah host atau port.

| Folder | Isi |
| --- | --- |
| `config/` | Pengaturan server, katalog, lokasi kampus, dan inisialisasi penyimpanan dummy |
| `controllers/` | Penerjemah permintaan HTTP ke operasi layanan |
| `middleware/` | Pembacaan sesi, pembatasan akses, dan format kesalahan |
| `routes/` | Alamat API publik dan alamat yang membutuhkan sesi |
| `schema/` | Data awal, validasi laporan, dan migrasi awal PostgreSQL |
| `services/` | Akun, transaksi, profil laporan, pencarian, dan aturan tenggat |
| `utils/` | Fungsi validasi, tanggal, dan kode transaksi |
| `tests/` | Pengujian integrasi dan aturan layanan |

## Endpoint

| Metode dan path | Fungsi |
| --- | --- |
| `GET /api/state` | Laporan, sesi, dan data sesuai peran, termasuk notifikasi dan rekomendasi |
| `GET /api/items` | ID hasil pencarian dan filter katalog melalui `q`, `type`, `cat`, `date`, `area`, dan `archive=true` |
| `POST /api/sessions/login` | Masuk dengan NIM atau email |
| `POST /api/sessions/register` | Mendaftarkan akun mahasiswa |
| `DELETE /api/session` | Mengakhiri sesi |
| `POST /api/items` | Membuat laporan kehilangan atau temuan |
| `POST /api/items/:id/:action` | Mengubah laporan dan menjalankan alur penitipan, klaim, chat, pengembalian, atau pengaduan |
| `POST /api/staff/:id/activate` | Mengaktifkan akun petugas melalui admin |

Kirim sesi dengan header `Authorization: Bearer <token>`. API hanya mengembalikan bukti, kode, dan percakapan kepada pihak yang berhak melihatnya.

## Integrasi PostgreSQL

Mode sekarang memakai `createMemoryState()` dan mengisi ulang data dummy setiap kali server dimulai. Dependensi backend dipasang lewat npm workspaces dengan lockfile di root.

`schema/001_initial.sql` adalah migrasi awal untuk database kosong. `DATABASE_URL` pada contoh konfigurasi disiapkan untuk tahap integrasi driver PostgreSQL. `createApi(store)` menerima implementasi layanan pengganti dengan metode `user`, `auth`, `logout`, `snapshot`, `search`, `create`, `act`, dan `activate`. Controller sudah mendukung operasi asinkron tanpa perubahan kontrak frontend.

Implementasi database perlu menjalankan perubahan status, riwayat, dan notifikasi dalam satu transaksi. Gunakan penguncian laporan dan klaim saat keputusan bersaing atau kode dipakai. Simpan hitungan percobaan kode yang salah meskipun operasi mengembalikan kesalahan. Simpan hash token sesi dan enkripsi kode yang masih perlu ditampilkan ke pihak yang berwenang. Jika enam laporan dummy dimigrasikan dengan ID tetap, sinkronkan sequence laporan sesudah seed.
## Kontrak frontend

React mengambil kategori, area, lokasi, tanggal WIB, dan pesan validasi dari properti `catalog` pada `GET /api/state`. Setiap laporan membawa `dateLabel`. Pencarian katalog memakai `GET /api/items`. Identitas pemanggil diambil dari sesi. Semua perubahan laporan dan transaksi melalui rute privat.

Konfigurasi `vercel.json` ditujukan untuk API dengan direktori proyek `backend/`. Frontend menggunakan path relatif `/api`, sehingga jika dihosting terpisah perlu meneruskan path tersebut ke server API. Untuk simulasi beberapa akun gunakan satu proses lokal. Tiap instance serverless memiliki RAM sendiri dan dapat dimulai ulang.


## Keterbatasan Sesi (Ditunda ke P2)

Saat ini autentikasi sesi menggunakan header `Authorization: Bearer <token>` dengan masa berlaku 24 jam (`expires_at`), pembatasan percobaan login + penguncian sementara 15 menit, pencabutan sesi tunggal/massal (`DELETE /api/session`, `DELETE /api/sessions`), dan migrasi hash sandi otomatis ke `bcrypt`. Migrasi penyimpanan token ke cookie `HttpOnly` + proteksi CSRF dicatat sebagai keterbatasan dan ditunda ke tahap P2.


## Tata Kelola Admin, CBAC Chat & Audit Log

- **Case-Based Access Control (CBAC)**: Admin tidak memiliki akses bebas membaca percakapan pengguna. Akses baca sementara (`read-only`, berlaku sesuai `chatAccessTtlMinutes`) hanya dapat diberikan melalui `POST /api/admin/cases/chat-access` pada kasus aktif (`arbitration`, `appeal`, `complaint`, `sla_escalation`) dengan alasan wajib, memberi notifikasi kepada pihak terkait, tercatat di `audit_logs`, dan otomatis dicabut saat kasus selesai atau masa akses berakhir. Admin berkomunikasi lewat ruang mediasi resmi (`mediation-note`) tanpa menyamar sebagai pengguna.
- **Endpoint Admin**:
  - `POST /api/admin/accounts/:id/action` (`warn`, `restrict`, `unrestrict`, `suspend`, `reactivate`)
  - `POST /api/admin/staff/:id/assign-service`
  - `POST /api/admin/services`, `POST /api/admin/services/:id/update`, `POST /api/admin/services/:id/toggle`, `DELETE /api/admin/services/:id`
  - `POST /api/admin/cases/chat-access`, `POST /api/admin/cases/chat-access/:id/revoke`
  - `POST /api/admin/settings`
  - Moderasi granular & penahanan serah terima lewat `POST /api/items/:id/:action` (`moderate-report`, `hold-handover`, `release-handover`, `revoke-approval`, `mediation-note`, `reject-all-claims`, `complaint-note`).
- **Audit Log**: Bersifat *append-only* (`audit_logs`) tanpa endpoint hapus/ubah, serta menyaring semua field sensitif (`password`, `token`, `otp`, `pickup`, `code`, `secret`, `messages`).
