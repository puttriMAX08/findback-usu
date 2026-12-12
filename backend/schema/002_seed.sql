BEGIN;

-- ============================================================================
-- Seed awal FindBack Fasilkom-TI (kompatibel dengan 001_initial.sql)
-- Aman dijalankan ulang (idempotent).
--
-- Password hash di bawah dihasilkan dengan scryptSync('Kampus-<id>-26', '<id>', 32)
-- agar cocok dengan verifikasi di backend/services/accounts.js:
--   ari         -> Kampus-ari-26
--   nia         -> Kampus-nia-26
--   bima        -> Kampus-bima-26
--   satpam      -> Kampus-satpam-26
--   kebersihan  -> Kampus-kebersihan-26 (active = false, menunggu persetujuan admin)
--   admin       -> Kampus-admin-26
-- ============================================================================

INSERT INTO accounts (id, name, email, nim, password_hash, role, active)
VALUES
  ('ari',        'Ari',                'ari@findback.test',        '241401001', decode('7031284a9c79a4e5447b496c764887527ab6731c8c80589b66cdfd94455756ce', 'hex'), 'user',  true),
  ('nia',        'Nia',                'nia@findback.test',        '241401002', decode('a67378d7774fcf51b0fef2318809cc272d1427b05c2a16c33c7de847bffc311a', 'hex'), 'user',  true),
  ('bima',       'Bima',               'bima@findback.test',       '241401003', decode('6934d62e6a4d8b37779742021c0d2a21104bdf02cab430202813548a63261c7b', 'hex'), 'user',  true),
  ('satpam',     'Satpam Fasilkom-TI', 'satpam@findback.test',     NULL,        decode('4b341bbb9b9de5cfc5ce644d6f0ab183ef27ff7d228ebcdc899f4b2e8ee707b5', 'hex'), 'staff', true),
  ('kebersihan', 'Petugas Kebersihan', 'kebersihan@findback.test', NULL,        decode('6a8144f136f665dc2d8b9d60739a2fc4538a704032579b98ea663ea14ffe097b', 'hex'), 'staff', false),
  ('admin',      'Admin kampus',       'admin@findback.test',      NULL,        decode('a7e586771d2e056e4df73f12bd084272494a1458567df4bd349bcbeaf97a2418', 'hex'), 'admin', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO campus_services (account_id, name, storage_location)
VALUES
  ('satpam',     'Pos Satpam Fasilkom-TI',        'Pos keamanan fakultas'),
  ('kebersihan', 'Layanan Kebersihan Fasilkom-TI', 'Ruang petugas kebersihan')
ON CONFLICT (account_id) DO NOTHING;

INSERT INTO reports (
  id,
  author_id,
  custodian_id,
  linked_lost_id,
  type,
  name,
  category,
  color,
  location,
  incident_date,
  description,
  secret_description,
  photo_ref,
  storage_location,
  last_activity_at,
  returned
)
VALUES
  (
    1,
    'ari',
    'satpam',
    NULL,
    'temuan',
    'Dompet kulit hitam',
    'Dompet',
    'Hitam',
    'Pendopo Fasilkom-TI',
    DATE '2026-11-28',
    'Ditemukan di dalam area pendopo.',
    'Ada kartu perpustakaan dan sobekan tiket biru di saku dalam.',
    '/foto/dompet-hitam.jpg',
    'Pos keamanan fakultas',
    TIMESTAMPTZ '2026-11-28 11:00:00+07',
    false
  ),
  (
    2,
    'nia',
    NULL,
    NULL,
    'hilang',
    'Dompet cokelat',
    'Dompet',
    'Cokelat',
    'Ruang Kelas Fasilkom-TI',
    DATE '2026-11-27',
    'Terakhir terlihat di bangku barisan belakang.',
    '',
    '/foto/dompet-cokelat.jpg',
    NULL,
    TIMESTAMPTZ '2026-11-27 15:30:00+07',
    false
  ),
  (
    3,
    'ari',
    'ari',
    NULL,
    'temuan',
    'Kunci motor Honda',
    'Kunci',
    'Hitam',
    'Parkiran Fasilkom-TI',
    DATE '2026-11-29',
    'Remote kunci motor hitam dengan gantungan hitam dan satu anak kunci.',
    'Huruf A tergores di belakang kepala kunci.',
    '/foto/kunci-motor.jpg',
    NULL,
    TIMESTAMPTZ '2026-11-29 08:20:00+07',
    false
  ),
  (
    4,
    'bima',
    NULL,
    NULL,
    'hilang',
    'Payung lipat biru',
    'Payung',
    'Biru',
    'Ruang Kelas 106',
    DATE '2026-11-26',
    'Ada stiker kecil di gagang.',
    '',
    '/foto/payung-biru.jpg',
    NULL,
    TIMESTAMPTZ '2026-11-26 13:10:00+07',
    false
  ),
  (
    5,
    'ari',
    'ari',
    NULL,
    'temuan',
    'Kartu Tanda Mahasiswa',
    'Kartu',
    'Putih',
    'Lab Pemrograman 2',
    DATE '2026-11-30',
    'Ditemukan di dekat meja aslab.',
    'Selubung kartu bertanda bintang kecil.',
    '/foto/ktm.jpg',
    NULL,
    TIMESTAMPTZ '2026-11-30 09:00:00+07',
    false
  ),
  (
    6,
    'ari',
    'ari',
    NULL,
    'temuan',
    'Earphone berkabel',
    'Elektronik',
    'Putih',
    'WiFi Corner',
    DATE '2026-11-25',
    'Kabel putih dengan konektor Lightning.',
    '',
    '/foto/earphone.jpg',
    NULL,
    TIMESTAMPTZ '2026-11-26 16:00:00+07',
    true
  )
ON CONFLICT (id) DO NOTHING;

-- Penitipan contoh:
-- - Laporan 1 sudah diterima oleh Satpam (state = 'accepted')
-- - Laporan 5 masih menunggu penyerahan ke Petugas Kebersihan (state = 'pending')
-- Catatan: code_ciphertext di seed memakai bytea UTF-8 demo; saat integrasi penuh,
-- gunakan enkripsi dari backend untuk kode transaksi baru.
INSERT INTO deposits (report_id, sender_id, target_id, code_ciphertext, attempts, state, created_at, resolved_at)
SELECT 1, 'ari', 'satpam', convert_to('FB-4821', 'UTF8'), 0, 'accepted', TIMESTAMPTZ '2026-11-28 10:15:00+07', TIMESTAMPTZ '2026-11-28 11:00:00+07'
WHERE NOT EXISTS (
  SELECT 1 FROM deposits WHERE report_id = 1 AND sender_id = 'ari' AND target_id = 'satpam'
);

INSERT INTO deposits (report_id, sender_id, target_id, code_ciphertext, attempts, state, created_at, resolved_at)
SELECT 5, 'ari', 'kebersihan', convert_to('FB-7305', 'UTF8'), 0, 'pending', TIMESTAMPTZ '2026-11-30 09:00:00+07', NULL
WHERE NOT EXISTS (
  SELECT 1 FROM deposits WHERE report_id = 5 AND state = 'pending'
);

-- Riwayat awal untuk keenam laporan contoh
INSERT INTO report_logs (report_id, message, recorded_at)
SELECT v.report_id, v.message, v.recorded_at
FROM (
  VALUES
    (1, 'Laporan temuan dibuat',                   TIMESTAMPTZ '2026-11-28 10:15:00+07'),
    (1, 'Diterima Satpam',                         TIMESTAMPTZ '2026-11-28 11:00:00+07'),
    (2, 'Laporan kehilangan dibuat',               TIMESTAMPTZ '2026-11-27 15:30:00+07'),
    (3, 'Laporan temuan dibuat',                   TIMESTAMPTZ '2026-11-29 08:20:00+07'),
    (4, 'Laporan kehilangan dibuat',               TIMESTAMPTZ '2026-11-26 13:10:00+07'),
    (5, 'Laporan temuan dibuat',                   TIMESTAMPTZ '2026-11-30 09:00:00+07'),
    (6, 'Laporan temuan dibuat',                   TIMESTAMPTZ '2026-11-25 12:00:00+07'),
    (6, 'Barang dikembalikan ke pemilik',          TIMESTAMPTZ '2026-11-26 16:00:00+07')
) AS v(report_id, message, recorded_at)
WHERE NOT EXISTS (
  SELECT 1
  FROM report_logs rl
  WHERE rl.report_id = v.report_id AND rl.message = v.message
);

-- Sinkronkan identity sequence tabel reports agar INSERT laporan baru mulai dari id = 7
SELECT setval(
  pg_get_serial_sequence('reports', 'id'),
  (SELECT COALESCE(MAX(id), 1) FROM reports),
  true
);

COMMIT;
