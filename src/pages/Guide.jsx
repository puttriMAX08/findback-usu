// Halaman Panduan Penggunaan & FAQ FindBack Fasilkom-TI (/panduan)
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  BookOpen, SearchX, PackageCheck, ShieldCheck, MessageSquare,
  KeyRound, Building2, Scale, HelpCircle, ArrowRight,
} from 'lucide-react'

const LOST_STEPS = [
  {
    num: 1,
    title: 'Cari di Daftar Barang terlebih dahulu',
    desc: 'Buka Beranda dan gunakan filter jenis "Temuan", kategori, area FASILKOM-TI, serta tanggal (dd/mm/yyyy) untuk mengecek apakah barang Anda sudah dilaporkan ditemukan.',
  },
  {
    num: 2,
    title: 'Buat Laporan Kehilangan jika belum ditemukan',
    desc: 'Klik "Lapor Hilang", lalu isi nama barang, kategori, warna, lokasi terakhir terlihat, perkiraan tanggal hilang, dan deskripsi umum. Jangan menuliskan data sensitif (seperti NIK/PIN) pada deskripsi publik.',
  },
  {
    num: 3,
    title: 'Pantau Rekomendasi Kecocokan & Chat',
    desc: 'Sistem akan menampilkan panel "Barang yang Mungkin Cocok" pada detail laporan Anda jika ada temuan serupa. Anda bisa menghubungi penemu/petugas lewat tombol Hubungi untuk memastikan kecocokan awal.',
  },
  {
    num: 4,
    title: 'Ajukan Klaim & Kaitkan Laporan Kehilangan',
    desc: 'Jika barang temuan cocok, klik "Ajukan Klaim", pilih laporan kehilangan Anda untuk dikaitkan, lalu tuliskan bukti kepemilikan spesifik (isi barang, tanda khusus, atau foto bukti privat).',
  },
  {
    num: 5,
    title: 'Serah Terima dengan Kode 6 Digit (atau Ditemukan Mandiri)',
    desc: 'Setelah klaim disetujui final, lakukan pertemuan langsung, klik konfirmasi penerimaan untuk memperoleh kode pengambilan 6 digit, lalu serahkan kode tersebut kepada penemu/petugas. Jika barang ternyata ketemu sendiri di luar FindBack, gunakan tombol "Barang sudah saya temukan".',
  },
]

const FOUND_STEPS = [
  {
    num: 1,
    title: 'Buat Laporan Barang Temuan',
    desc: 'Klik "Lapor Temuan" (atau klik "Saya menemukan barang ini" langsung dari halaman laporan kehilangan yang cocok). Isi informasi umum barang, lokasi temuan, tanggal, dan foto secukupnya.',
  },
  {
    num: 2,
    title: 'Isi Ciri Khusus Rahasia (Privat)',
    desc: 'Tuliskan detail yang hanya diketahui pemilik asli (misalnya isi dompet, stiker kecil, goresan, atau nomor tertentu) pada kolom "Ciri khusus barang". Informasi ini tidak ditampilkan ke publik.',
  },
  {
    num: 3,
    title: 'Pilih Simpan Sendiri atau Titipkan ke Petugas Fakultas',
    desc: 'Anda dapat menyimpan barang sementara atau memilih "Titipkan kepada petugas fakultas" (mis. Pos Satpam FASILKOM-TI). Jika dititipkan, sistem membuat kode penitipan 6 digit — tunjukkan kode tersebut saat menyerahkan barang ke petugas agar tanggung jawab berpindah secara resmi.',
  },
  {
    num: 4,
    title: 'Periksa Klaim yang Masuk dengan Adil',
    desc: 'Bandingkan bukti yang diajukan pengklaim dengan ciri khusus barang. Anda dapat berkomunikasi melalui Chat Klaim jika butuh penjelasan tambahan. Setiap persetujuan atau penolakan wajib disertai alasan jelas.',
  },
  {
    num: 5,
    title: 'Konfirmasi Serah Terima Fisik',
    desc: 'Saat bertemu pemilik sah, minta kode pengambilan 6 digit dari pemilik lalu masukkan pada halaman Serah Terima. Setelah terverifikasi, laporan temuan dan laporan kehilangan pemilik otomatis ditandai selesai.',
  },
]

const FAQ_ITEMS = [
  {
    q: 'Kenapa akun baru harus menunggu verifikasi Admin dulu?',
    a: 'FindBack khusus untuk civitas akademika FASILKOM-TI USU. Verifikasi identitas (NIM/NIP/NIDN/ID Petugas) oleh Admin mencegah akun palsu dan menjaga akuntabilitas setiap laporan serta klaim barang. Selama menunggu verifikasi, Anda tetap dapat masuk untuk memantau status dan melihat daftar barang publik.',
  },
  {
    q: 'Apa bedanya Deskripsi Publik dan Ciri Khusus Rahasia saat melapor temuan?',
    a: 'Deskripsi Publik tampil untuk semua orang agar pemilik bisa mengenali barangnya secara umum (misalnya "Dompet kulit hitam di Pendopo"). Ciri Khusus Rahasia bersifat privat — hanya terlihat oleh penemu/penyimpan dan Admin saat mediasi — untuk menguji apakah pengaju klaim benar-benar pemilik asli.',
  },
  {
    q: 'Apakah saya harus membuat laporan kehilangan dulu untuk mengklaim barang temuan?',
    a: 'Tidak wajib. Anda tetap bisa langsung mengajukan klaim pada barang temuan yang memang milik Anda. Namun jika Anda sudah punya laporan kehilangan aktif, kaitkan pada formulir klaim agar laporan kehilangan Anda otomatis tertutup setelah serah terima selesai.',
  },
  {
    q: 'Bagaimana jika ada dua orang atau lebih yang mengklaim barang yang sama?',
    a: 'Sistem otomatis mendeteksi persaingan klaim dan meneruskannya ke Mediasi Admin. Penemu atau petugas tidak boleh menentukan pemenang secara sepihak. Admin akan membandingkan bukti seluruh pengaju, dapat meminta keterangan tambahan secara privat lewat Komunikasi Kasus, lalu menerbitkan keputusan sementara beserta masa keberatan.',
  },
  {
    q: 'Bagaimana cara membalas pertanyaan atau permintaan keterangan dari Admin?',
    a: 'Saat Admin mengirim permintaan keterangan, Anda menerima notifikasi di dalam website. Anda bisa membukanya dari halaman Notifikasi, banner pada Detail Klaim, atau halaman Chat (filter "Kasus"). Balasan dan lampiran foto Anda bersifat privat — tidak dapat dilihat oleh pengaju pesaing.',
  },
  {
    q: 'Bagaimana cara kerja penitipan barang ke Petugas Fakultas?',
    a: 'Saat penemu mengajukan penitipan, tanggung jawab barang belum berpindah sampai petugas memeriksa barang secara fisik dan mengonfirmasi kode penitipan 6 digit. Setelah diterima, barang masuk ke inventaris unit layanan fakultas (bukan milik satu akun petugas saja) dan petugas yang bertugas akan menangani verifikasi klaim serta serah terima.',
  },
  {
    q: 'Bagaimana jika barang hilang saya ternyata ditemukan sendiri (bukan lewat FindBack)?',
    a: 'Buka halaman detail laporan kehilangan Anda lalu klik "Barang sudah saya temukan". Laporan akan ditutup dengan metode "Ditemukan secara mandiri" tanpa membuat riwayat klaim atau serah terima fiktif.',
  },
  {
    q: 'Bagaimana jika terjadi kesalahan pengembalian atau masalah setelah serah terima?',
    a: 'Pada barang temuan yang telah melalui transaksi pengembalian, tersedia formulir Pengaduan Pengembalian yang diteruskan ke Admin untuk pemeriksaan. Untuk laporan yang ditemukan secara mandiri, formulir pengaduan pengembalian memang tidak ditampilkan karena tidak ada transaksi pengembalian melalui FindBack.',
  },
  {
    q: 'Apakah nomor telepon dan percakapan chat saya aman?',
    a: 'Ya. Nomor telepon pengguna lain tidak pernah ditampilkan secara terbuka, dan percakapan klaim bersifat privat antar pihak terkait. Bahkan Admin tidak dapat membaca chat privat tanpa dasar kasus aktif yang sah (tercatat di audit log dan diberitahukan ke pengguna).',
  },
]

export default function Guide({ role }) {
  const [tab, setTab] = useState('hilang') // hilang | temuan | mediasi

  return (
    <div className="guide-page">
      <header className="guide-hero">
        <div>
          <span className="eyebrow" style={{ color: 'var(--gold)' }}>Pusat Bantuan &amp; FAQ</span>
          <h1>Panduan Penggunaan FindBack FASILKOM-TI</h1>
          <p>
            Pelajari langkah lengkap melaporkan barang hilang, mencatat barang temuan, menitipkan ke petugas fakultas,
            verifikasi klaim, hingga serah terima aman dengan kode 6 digit.
          </p>
        </div>
        <div className="guide-hero-actions">
          <Link className="btn gold" to={role ? '/lapor/hilang' : '/masuk?next=%2Flapor%2Fhilang'}>
            <SearchX size={16} /> Lapor Hilang
          </Link>
          <Link className="btn ghost" to={role ? '/lapor/temuan' : '/masuk?next=%2Flapor%2Ftemuan'}>
            <PackageCheck size={16} /> Lapor Temuan
          </Link>
        </div>
      </header>

      {/* TUTORIAL BERDASARKAN ALUR */}
      <section className="box">
        <div className="guide-section-head">
          <div>
            <h2><BookOpen size={20} style={{ verticalAlign: '-3px', marginRight: 8 }} />Tutorial Langkah demi Langkah</h2>
            <p className="meta">Pilih skenario yang sesuai dengan kebutuhan Anda saat ini.</p>
          </div>
          <div className="tabs" role="tablist" aria-label="Pilih alur panduan">
            <button type="button" role="tab" aria-pressed={tab === 'hilang'} onClick={() => setTab('hilang')}>
              Saya Kehilangan Barang
            </button>
            <button type="button" role="tab" aria-pressed={tab === 'temuan'} onClick={() => setTab('temuan')}>
              Saya Menemukan Barang
            </button>
            <button type="button" role="tab" aria-pressed={tab === 'mediasi'} onClick={() => setTab('mediasi')}>
              Klaim, Mediasi &amp; Keamanan
            </button>
          </div>
        </div>

        {tab === 'hilang' && (
          <ol className="guide-step-list">
            {LOST_STEPS.map(s => (
              <li key={s.num} className="guide-step-card">
                <span className="guide-step-num is-lost">{s.num}</span>
                <div>
                  <h3>{s.title}</h3>
                  <p>{s.desc}</p>
                </div>
              </li>
            ))}
          </ol>
        )}

        {tab === 'temuan' && (
          <ol className="guide-step-list">
            {FOUND_STEPS.map(s => (
              <li key={s.num} className="guide-step-card">
                <span className="guide-step-num is-found">{s.num}</span>
                <div>
                  <h3>{s.title}</h3>
                  <p>{s.desc}</p>
                </div>
              </li>
            ))}
          </ol>
        )}

        {tab === 'mediasi' && (
          <div className="guide-pillar-grid">
            <article className="guide-pillar">
              <KeyRound size={20} />
              <h3>Kode Verifikasi 6 Digit</h3>
              <p>Digunakan untuk dua transaksi fisik: <strong>Kode Penitipan</strong> (saat menyerahkan temuan ke petugas) dan <strong>Kode Pengambilan</strong> (saat pemilik menerima barang). Kode bersifat rahasia, sekali pakai, dan memiliki batas waktu.</p>
            </article>
            <article className="guide-pillar">
              <Building2 size={20} />
              <h3>Penitipan ke Unit Layanan</h3>
              <p>Penemu dapat menitipkan barang ke Pos Satpam atau layanan fakultas. Setelah dikonfirmasi petugas, barang dicatat ke inventaris resmi unit layanan dan tetap aman meski petugas berganti shift.</p>
            </article>
            <article className="guide-pillar">
              <Scale size={20} />
              <h3>Mediasi &amp; Masa Keberatan</h3>
              <p>Jika lebih dari satu pengguna mengklaim barang yang sama, Admin menjadi penengah berdasarkan bukti. Persetujuan awal bersifat sementara hingga masa keberatan selesai.</p>
            </article>
            <article className="guide-pillar">
              <MessageSquare size={20} />
              <h3>Chat &amp; Komunikasi Kasus</h3>
              <p>Gunakan <strong>Chat</strong> untuk tanya jawab awal atau verifikasi klaim. Jika Admin meminta keterangan tambahan pada kasus mediasi/pengaduan, balas langsung melalui filter <strong>Kasus</strong> di halaman Chat.</p>
            </article>
          </div>
        )}
      </section>

      {/* FAQ */}
      <section className="box">
        <h2><HelpCircle size={20} style={{ verticalAlign: '-3px', marginRight: 8 }} />Pertanyaan yang Sering Diajukan (FAQ)</h2>
        <div className="guide-faq-list">
          {FAQ_ITEMS.map((item, idx) => (
            <details key={idx} className="guide-faq-item" open={idx === 0}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <div className="box guide-footer-cta">
        <div>
          <h3><ShieldCheck size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />Siap menggunakan FindBack?</h3>
          <p className="meta" style={{ margin: 0 }}>
            Semua laporan dan transaksi mengutamakan kejujuran, transparansi, dan perlindungan privasi civitas FASILKOM-TI USU.
          </p>
        </div>
        <Link className="btn" to="/">Kembali ke Beranda <ArrowRight size={16} /></Link>
      </div>
    </div>
  )
}
