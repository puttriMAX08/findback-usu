# FindBack Fasilkom-TI USU

> **Platform *Lost and Found* resmi lingkungan Fakultas Ilmu Komputer dan Teknologi Informasi, Universitas Sumatera Utara.**

FindBack Fasilkom-TI dirancang sebagai proyek **Etika Profesi** yang mengedepankan nilai **kejujuran, integritas, keadilan, tanggung jawab, transparansi, akuntabilitas, dan perlindungan privasi**. Sistem ini memfasilitasi pelaporan barang hilang dan temuan, pencocokan otomatis berbasis aturan, penitipan fisik pada unit layanan fakultas, verifikasi kepemilikan yang objektif, mediasi sengketa oleh Admin, hingga serah terima barang dua arah dengan kode verifikasi.

---

## Daftar Isi

- [Teknologi yang Digunakan](#teknologi-yang-digunakan)
- [Fitur Utama Berdasarkan Peran](#fitur-utama-berdasarkan-peran)
- [Struktur Proyek](#struktur-proyek)
- [Menjalankan Proyek Secara Lokal](#menjalankan-proyek-secara-lokal)
- [Akun Demo Pengujian](#akun-demo-pengujian)
- [Panduan Penggunaan Website](#panduan-penggunaan-website)
- [Panduan Hosting di Vercel + Supabase](#panduan-hosting-di-vercel--supabase)
- [Cara Mengecek Error & Log di Vercel](#cara-mengecek-error--log-di-vercel)
- [Pengujian & Build](#pengujian--build)

---

## Teknologi yang Digunakan

| Lapisan | Teknologi |
| --- | --- |
| **Frontend** | React 18, React Router 7, Vite 8, Lucide Icons, Web Notification API & Web Audio API |
| **Backend** | Node.js (ESM), Express 5, `bcryptjs` (hash sandi) |
| **Database** | PostgreSQL (`pg` driver) — mendukung **Supabase**, **Neon**, atau PostgreSQL lokal |
| **Deployment** | Vercel (Static Frontend + Serverless Express API di `/api`) |
| **Pengujian** | Node.js Test Runner (`node --test`) + `@electric-sql/pglite` |

---

## Fitur Utama Berdasarkan Peran

### 1. Pengunjung (*Guest*)
- Melihat daftar laporan **Barang Hilang** dan **Barang Temuan** publik beserta penanda status dan kategori.
- Mencari & menyaring laporan berdasarkan kategori, jenis laporan, lokasi, dan rentang tanggal (`dd/mm/yyyy`).
- Membaca panduan penggunaan lengkap & FAQ di halaman `/panduan`.

### 2. Pengguna Terverifikasi (Mahasiswa, Dosen, Tenaga Kependidikan)
- **Registrasi & Verifikasi Identitas**: Pendaftaran menggunakan identitas institusional (NIM/NIP/NIDN) yang diperiksa dan disetujui oleh Admin Fakultas.
- **Pelaporan Barang**: Membuat laporan barang hilang atau temuan (dilengkapi foto, lokasi, ciri umum, dan ciri rahasia khusus untuk verifikasi).
- **Rekomendasi Pencocokan Otomatis (*Rule-Based Matching*)**: Sistem menghitung skor kemiripan berdasarkan kategori, nama/deskripsi, warna, lokasi, dan tanggal kejadian tanpa menetapkan kepemilikan secara sepihak.
- **Klaim & Verifikasi Kepemilikan**: Mengajukan klaim barang temuan dengan bukti/ciri khusus, menautkan laporan kehilangan terkait, dan berkomunikasi lewat **Chat terisolasi per laporan**.
- **Penitipan ke Unit Layanan**: Menitipkan barang temuan ke Pos Satpam / unit layanan fakultas menggunakan kode penitipan 6 digit.
- **Serah Terima Dua Arah**: Konfirmasi pengambilan fisik menggunakan kode pengambilan sekali pakai yang hanya dapat dibuka setelah klaim disetujui final.
- **Keberatan & Pengaduan**: Mengajukan keberatan dalam masa sanggah atau membuat pengaduan pasca-pengembalian apabila terjadi masalah.
- **Alert Web Langsung**: Popup toast, suara chime halus, penanda jumlah di judul tab browser, dan notifikasi asli browser (*Web Notification API*) tanpa bergantung pada WhatsApp.

### 3. Petugas Layanan Fakultas
- Memiliki seluruh hak dasar Pengguna (terpisah dari aktivitas dinas) ditambah **Workspace Layanan Petugas** (`/petugas`):
  - **Ringkasan Operasional** & daftar pekerjaan prioritas.
  - **Penitipan**: Memverifikasi kode penitipan dari penemu dan mencatat penerimaan fisik ke inventaris unit layanan.
  - **Inventaris Unit**: Mengelola barang yang tersimpan di unit layanan (termasuk mencatat barang temuan langsung tanpa laporan sebelumnya).
  - **Klaim Masuk & Pengambilan**: Memeriksa bukti klaim barang yang berada di bawah tanggung jawab unit layanan dan memverifikasi kode pengambilan.
  - Aturan *conflict-of-interest*: Petugas dilarang memeriksa atau menyetujui klaim yang melibatkan barang/kepentingan pribadinya.

### 4. Admin Fakultas
- **Dedicated Admin Dashboard** (`/admin`) dengan sidebar vertikal dan *live badge*:
  - **Ringkasan**: 4 KPI utama, daftar *Membutuhkan Perhatian*, distribusi status laporan, dan aktivitas terbaru.
  - **Laporan Barang**: Dialog Detail Laporan, Moderasi Laporan (sembunyikan dari publik, tahan serah terima, tandai cek fisik), dan **Moderasi Blur Foto** untuk melindungi data sensitif (seperti KTM/KTP).
  - **Mediasi & Keberatan**: Workspace 5 tab (*Ringkasan*, *Bukti & Klaim*, *Komunikasi*, *Keputusan*, *Riwayat*) dengan **Keputusan Mediasi Atomik** (*Setujui Satu Klaim*, *Tolak Seluruh Klaim*, atau *Lanjutkan Pemeriksaan*) serta *Case-Based Access Control* (CBAC) untuk percakapan privat.
  - **Pengaduan**: Menangani pengaduan pengembalian maupun sengketa penyalahgunaan identitas.
  - **Pengguna & Petugas**: Antrean verifikasi pendaftaran, persetujuan/penolakan/permintaan perbaikan data, peringatan, pembatasan, penangguhan akun, pemulihan kata sandi, dan penugasan unit layanan petugas melalui dialog **Kelola**.
  - **Layanan Fakultas**: Menambah, mengubah, menonaktifkan unit layanan (wajib memindahkan barang aktif terlebih dahulu), dan menetapkan petugas penanggung jawab.
  - **Notifikasi Administratif, Riwayat Aktivitas (*Audit Log*), & Pengaturan Kebijakan SLA**.

---

## Struktur Proyek

```text
findback-usu/
├── api/
│   └── index.js                # Entry point Serverless Express untuk Vercel (/api)
├── backend/
│   ├── config/                 # Konfigurasi env, pengaturan SLA, template
│   ├── middleware/             # Autentikasi sesi & penanganan error HTTP
│   ├── routes/                 # Endpoint API publik & privat
│   ├── schema/
│   │   ├── migrations/         # File migrasi SQL berurutan (001 - 009+)
│   │   ├── migrate.js          # Script migrasi & seeding PostgreSQL
│   │   └── *.js                # Validasi input laporan & lampiran chat
│   ├── services/               # Logika bisnis (pgStore, matching, tracking, lifecycle, moderasi)
│   ├── tests/                  # Suite pengujian otomatis (node --test)
│   └── index.js                # Entry point server Node.js lokal
├── src/
│   ├── assets/                 # Ilustrasi SVG kampus & kategori barang
│   ├── components/             # Layout, ItemCard, LiveAlerts, PhotoModeration, AdminPrimitives
│   ├── config/                 # Klien HTTP API & manajemen sesi
│   ├── hooks/                  # useBackend (sinkronisasi state & aksi mutasi)
│   ├── pages/                  # Home, Detail, Auth, Profile, Report, Claim, ChatCenter, Handover, Guide
│   │   └── admin/              # AdminShell, AdminOverview, AdminSections, AdminMediationWorkspace
│   └── styles/                 # Stylesheet khusus Admin Dashboard
├── public/foto/                # Aset foto awal untuk seed demo
├── vercel.json                 # Konfigurasi build, rewrites, & serverless function Vercel
└── package.json                # Script utama frontend, backend, migrasi, & pengujian
```

---

## Menjalankan Proyek Secara Lokal

### 1. Prasyarat
- **Node.js v20.12** atau lebih baru (`node -v`)
- **npm** (bawaan Node.js)
- Database **PostgreSQL** (disarankan menggunakan **Supabase** atau **Neon**, atau PostgreSQL lokal)

### 2. Clone & Instalasi Dependensi

```bash
git clone <url-repository-anda>
cd findback-usu
npm install
```

> Jika muncul peringatan *peer dependency* pada beberapa versi npm, gunakan:
> ```bash
> npm install --legacy-peer-deps
> ```

### 3. Konfigurasi Environment (`backend/.env`)

Buat file `backend/.env` di dalam folder `backend/` dan isi dengan connection string PostgreSQL Anda:

```env
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres
PORT=3000
HOST=127.0.0.1
```

> **Tips Supabase:** Gunakan connection string dari menu **Connect → Session Pooler** (port `5432`) atau **Transaction Pooler** (port `6543`) agar kompatibel dengan jaringan IPv4.

### 4. Migrasi Skema & Seed Data Awal

Jalankan perintah berikut sekali untuk membuat seluruh tabel dan mengisi data awal (akun demo, unit layanan fakultas, dan contoh laporan):

```bash
npm run db:seed
```

*(Jika hanya ingin menjalankan migrasi tabel tanpa data contoh, gunakan `npm run db:migrate`.)*

### 5. Jalankan Aplikasi (Mode Pengembangan)

Buka **2 terminal** terpisah di root proyek:

- **Terminal 1 — Backend Express (port 3000):**
  ```bash
  npm start
  ```
- **Terminal 2 — Frontend Vite (port 5173):**
  ```bash
  npm run dev
  ```

Buka browser dan akses **`http://localhost:5173`**. Vite secara otomatis meneruskan permintaan `/api/*` ke backend di `http://127.0.0.1:3000`.

### 6. Menjalankan Hasil Build Produksi Secara Lokal

```bash
npm run build
npm start
```
Lalu buka **`http://127.0.0.1:3000`**.

---

## Akun Demo Pengujian

Setelah menjalankan `npm run db:seed`, akun berikut siap digunakan pada halaman **Masuk** (`/masuk`):

| Nama | Peran | NIM / Identitas | Email | Kata Sandi |
| --- | --- | --- | --- | --- |
| **Ari** | Mahasiswa | `241401001` | `ari@findback.test` | `Kampus-ari-26` |
| **Nia** | Mahasiswa | `241401002` | `nia@findback.test` | `Kampus-nia-26` |
| **Bima** | Mahasiswa | `241401003` | `bima@findback.test` | `Kampus-bima-26` |
| **Satpam Fasilkom-TI** | Petugas (Aktif) | — | `satpam@findback.test` | `Kampus-satpam-26` |
| **Petugas Kebersihan** | Petugas *(Menunggu Verifikasi)* | — | `kebersihan@findback.test` | `Kampus-kebersihan-26` |
| **Admin Fasilkom-TI** | Admin | — | `admin@findback.test` | `Kampus-admin-26` |

> Untuk menguji transaksi dua pihak secara bersamaan (misalnya penemu vs pengaju klaim), buka dua profil browser berbeda atau mode *Incognito* agar token sesi tidak saling menimpa.

---

## Panduan Penggunaan Website

Panduan interaktif lengkap juga tersedia langsung di dalam website pada menu **Panduan** (`/panduan`). Ringkasan alur utama:

1. **Pendaftaran Akun Baru**:
   - Buka `/daftar`, pilih jenis pengguna (Mahasiswa/Dosen/Tendik/Petugas), isi identitas institusional dan kontak, lalu kirim.
   - Akun berstatus **Menunggu verifikasi Admin**. Admin meninjau dan menyetujui pendaftaran melalui **Dashboard Admin → Pengguna & Petugas**.
2. **Melaporkan Barang Hilang / Temuan**:
   - Klik **Lapor Hilang** atau **Lapor Temuan** di navigasi atas.
   - Lengkapi nama barang, kategori, warna, lokasi, tanggal kejadian (`dd/mm/yyyy`), deskripsi publik, dan foto.
   - Untuk barang temuan, simpan **ciri rahasia** (tidak tampil ke publik) sebagai bahan verifikasi saat ada yang mengklaim.
3. **Menitipkan Barang Temuan ke Petugas (Opsional)**:
   - Di halaman detail barang temuan milik Anda, pilih **Titipkan ke Petugas** dan pilih unit layanan (mis. Pos Satpam Fasilkom-TI).
   - Serahkan barang beserta **kode penitipan 6 digit** ke petugas. Setelah petugas memverifikasi kode di `/petugas`, tanggung jawab penyimpanan resmi berpindah ke unit layanan fakultas.
4. **Mengajukan Klaim & Verifikasi**:
   - Pemilik barang membuka laporan temuan, klik **Ajukan Klaim**, lalu tuliskan bukti kepemilikan/ciri khusus.
   - Jika pemilik juga pernah membuat laporan kehilangan, tautkan laporan tersebut agar kedua laporan otomatis selesai bersamaan saat barang dikembalikan.
   - Penemu atau Petugas memeriksa bukti, dapat berdiskusi lewat **Chat**, lalu menyetujui atau menolak klaim dengan alasan jelas.
5. **Persaingan Klaim & Mediasi Admin**:
   - Jika lebih dari satu orang mengklaim barang yang sama, transaksi otomatis masuk **Mediasi Admin** dan serah terima ditahan sementara.
   - Admin membandingkan seluruh klaim di **Dashboard Admin → Mediasi & Keberatan** dan menerbitkan keputusan atomik beserta masa keberatan.
6. **Serah Terima Barang**:
   - Setelah klaim disetujui final, pemilik dan penyimpan bertemu langsung.
   - Pemilik menekan konfirmasi penerimaan untuk memperoleh **kode pengambilan**, lalu penyimpan memasukkan kode tersebut pada halaman **Serah Terima** (`/serah-terima/:id`). Status barang berubah menjadi **Dikembalikan**.
7. **Mengaktifkan Alert Web Langsung**:
   - Buka halaman **Notifikasi** (`/notifikasi` atau menu **Notifikasi** di Admin), klik **Aktifkan Alert Browser**, lalu izinkan notifikasi pada popup browser. Gunakan tombol **Tes Alert** untuk memastikan popup dan suara alert bekerja.

---

## Panduan Hosting di Vercel + Supabase

Karena proyek ini sudah dilengkapi [vercel.json](vercel.json) dan entry point serverless [api/index.js](api/index.js), frontend (React/Vite) dan backend (Express API) dapat di-hosting sekaligus dalam **satu proyek Vercel**.

### Langkah 1 — Siapkan Database PostgreSQL di Supabase
1. Login ke [Supabase Dashboard](https://supabase.com/dashboard) dan buka proyek database Anda.
2. Klik tombol **Connect** di bagian atas halaman.
3. Pilih tab **Connection string → URI**.
4. **PENTING (Wajib diperhatikan untuk Vercel):**
   - Jangan gunakan **Direct connection** (`db.<ref>.supabase.co:5432`) karena hanya mendukung IPv6, sedangkan Vercel Serverless berjalan di IPv4 dan akan gagal konek!
   - Pilih **Session Pooler** (port `5432`) atau **Transaction Pooler** (port `6543`), yang alamat host-nya berbentuk:
     ```text
     postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:6543/postgres
     ```
   - Ganti `[YOUR-PASSWORD]` dengan password database Anda (jika password mengandung karakter spesial seperti `@`, `#`, `?`, `%`, lakukan URL-encode terlebih dahulu, misalnya `@` → `%40`).
5. Jalankan migrasi & seed dari terminal lokal Anda ke database Supabase baru tersebut (pastikan `backend/.env` sudah berisi URI Supabase yang baru):
   ```bash
   npm run db:seed
   ```

### Langkah 2 — Perbarui `DATABASE_URL` di Vercel Dashboard
Jika sebelumnya proyek sudah pernah di-hosting dengan database lama (misalnya Neon), Anda **wajib memperbarui Environment Variable di Vercel**:

1. Buka [Vercel Dashboard](https://vercel.com/dashboard) → klik proyek **findback-usu**.
2. Masuk ke tab **Settings** (menu atas) → pilih **Environment Variables** (sidebar kiri).
3. Cari variabel `DATABASE_URL`:
   - Jika sudah ada, klik ikon titik tiga (`⋯`) → **Edit**, lalu tempelkan URI **Pooler Supabase** yang baru.
   - Jika belum ada, klik **Add New**, isi:
     - **Key**: `DATABASE_URL`
     - **Value**: URI Pooler Supabase Anda
     - **Environments**: centang **Production**, **Preview**, dan **Development**.
4. Klik **Save**.

### Langkah 3 — Deploy / Redeploy ke Production
Anda bisa memilih salah satu dari dua cara:

- **Cara A — Lewat Vercel Dashboard (Paling Mudah):**
  1. Buka tab **Deployments** di proyek Vercel Anda.
  2. Klik ikon titik tiga (`⋯`) pada deployment terbaru → klik **Redeploy**.
  3. *(Opsional)* Hapus centang *Use existing Build Cache* agar build benar-benar segar, lalu klik **Redeploy**.
- **Cara B — Lewat Terminal (Vercel CLI):**
  ```bash
  npx vercel --prod
  ```
- **Cara C — Otomatis lewat Git Push:**
  Setiap kali Anda melakukan `git push origin main` (atau merge PR ke `main`), Vercel akan otomatis membangun dan men-deploy ulang proyek jika repositori GitHub sudah terhubung di **Settings → Git**.

---

## Cara Mengecek Error & Log di Vercel

Jika `vercel --prod` gagal atau website tidak bisa memuat data setelah deploy, ikuti langkah ini untuk melihat penyebab pastinya di Vercel:

### 1. Cek Error Saat Build (Gagal Deploy / Status *Error* Merah)
1. Buka [Vercel Dashboard](https://vercel.com/dashboard) → pilih proyek Anda.
2. Klik tab **Deployments** di bar atas.
3. Klik baris deployment yang berstatus **Error** (bulatan merah).
4. Buka bagian **Building** (atau klik tombol **Inspect Deployment** → tab **Build Logs**).
5. Gulir ke bagian paling bawah yang berwarna merah—di situ tertera pesan error persisnya (misalnya error syntax, dependensi gagal terpasang, atau build command gagal).

### 2. Cek Error Saat Website Sudah Terbuka (API 500 / Gagal Konek Database)
1. Di halaman proyek Vercel Anda, klik tab **Logs** (di menu atas, sebelah *Deployments* / *Analytics*).
2. Di kolom filter kiri, centang **Errors** atau filter path `/api`.
3. Buka website Anda di tab lain (atau akses `https://<domain-anda>.vercel.app/api/state`) lalu refresh tab **Logs** di Vercel.
4. Klik salah satu baris log berwarna merah (`500`) untuk melihat detail stack trace dari Express/PostgreSQL.

### Penyebab Paling Umum Setelah Ganti Database ke Supabase

| Gejala di Log Vercel | Penyebab | Solusi |
| --- | --- | --- |
| `ENOTFOUND` / `ENETUNREACH` / `ECONNREFUSED` | Memakai **Direct Connection** (IPv6) dari Supabase | Ganti `DATABASE_URL` di Vercel ke **Session Pooler** atau **Transaction Pooler** (`*.pooler.supabase.com`) |
| `password authentication failed` | Password salah atau karakter khusus belum di-encode | Periksa ulang password; ubah `@` jadi `%40`, `#` jadi `%23`, `!` jadi `%21` |
| `relation "users" does not exist` | Database baru masih kosong belum dimigrasi | Jalankan `npm run db:seed` dari lokal dengan `backend/.env` mengarah ke Supabase baru |
| `DATABASE_URL` masih mengarah ke Neon (`quota exceeded` / `53000`) | Variabel `DATABASE_URL` di Vercel belum diganti atau belum di-**Redeploy** | Edit `DATABASE_URL` di **Settings → Environment Variables**, lalu wajib klik **Redeploy** |
| Build gagal karena *peer dependency conflict* | Versi Vite/React plugin di npm strict | Pastikan `vercel.json` memiliki `"installCommand": "npm install --legacy-peer-deps"` |

---

## Pengujian & Build

Jalankan seluruh suite pengujian backend (aturan transaksi, hak akses, mediasi atomik, pencocokan & resolusi laporan, serta logika kondisional):

```bash
npm test
```

Uji kompilasi produksi frontend:

```bash
npm run build
```

---

## Lisensi & Catatan Etika

Proyek ini dikembangkan untuk keperluan akademik mata kuliah **Etika Profesi — Ilmu Komputer, FASILKOM-TI Universitas Sumatera Utara**. Gunakan data fiktif untuk keperluan demonstrasi. Pemeriksaan fisik dan penilaian bukti kepemilikan tetap dilakukan oleh manusia (penemu, petugas layanan fakultas, atau admin mediator) dengan seluruh keputusan penting tercatat dalam *audit log*.
