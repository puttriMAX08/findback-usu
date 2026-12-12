# Dokumentasi Template WhatsApp — FindBack Fasilkom-TI (M2)

Semua pesan WhatsApp yang dikirim FindBack wajib memakai template resmi dari registry [`backend/config/waTemplates.js`](../backend/config/waTemplates.js) dan dicatat pada tabel `wa_outbox` (tahan restart, idempoten, dengan retry eksponensial).

## Aturan Keamanan Isi Pesan

1. **Dilarang memuat data sensitif**: tidak boleh menyertakan ciri rahasia penemu (`secret`), bukti klaim (`evidence`), foto/lampiran, nomor kontak orang lain, atau kode pengambilan/penitipan.
2. **Tautan internal saja**: setiap tautan hanya merujuk rute internal aplikasi yang mewajibkan login (misalnya `/barang/:id`, `/notifikasi`, `/chat`, `/profil`, `/petugas`, `/admin`).
3. **Kegagalan kirim non-fatal**: kegagalan provider WhatsApp tidak pernah membatalkan transaksi bisnis utama; pesan akan antre ulang dengan *exponential backoff* (`30s`, `60s`, `120s`, `240s`, maks 5 percobaan).
4. **Batas kirim & preferensi**:
   - OTP memiliki batas sendiri: jeda 60 detik, maks 3 kirim/jam per nomor dan per IP.
   - Pesan `utility` non-wajib dibatasi maks `10` pesan/jam per nomor (`WA_HOURLY_LIMIT`) dan dapat diatur pengguna lewat menu **Profil → Keamanan**.
   - Peristiwa **OTP** dan **keamanan akun** bersifat **wajib** dan tidak dapat dinonaktifkan.

## Daftar Template

| Event (`event_type`) | Nama Template | Kategori Meta | Wajib | Rute Internal | Parameter |
| --- | --- | --- | :---: | --- | --- |
| `otp` | `findback_auth_otp` | `authentication` | Ya | `/masuk` | `{{1}}` kode 6 digit, `{{2}}` tujuan (`pendaftaran akun` / `pemulihan kata sandi` / `ganti nomor WhatsApp`) |
| `account_approved` | `findback_account_approved` | `utility` | Ya | `/masuk` | `{{1}}` nama akun |
| `account_rejected` | `findback_account_rejected` | `utility` | Ya | `/daftar` | `{{1}}` nama akun |
| `admin_registration_queue` | `findback_admin_reg_queue` | `utility` | Ya | `/admin` | `{{1}}` nama pendaftar |
| `account_security` | `findback_account_security` | `utility` | Ya | `/profil` | `{{1}}` ringkasan keamanan, `{{2}}` rute internal |
| `match_found` | `findback_match_found` | `utility` | Tidak | `/barang/:id` | `{{1}}` nama barang, `{{2}}` rute internal |
| `ktm_hint` | `findback_ktm_hint` | `utility` | Tidak | `/barang/:id` | `{{1}}` nama laporan kartu/KTM, `{{2}}` rute internal |
| `claim_new` | `findback_claim_new` | `utility` | Tidak | `/barang/:id` | `{{1}}` nama barang, `{{2}}` rute internal |
| `claim_decision` | `findback_claim_decision` | `utility` | Tidak | `/barang/:id` | `{{1}}` nama barang, `{{2}}` status keputusan, `{{3}}` rute internal |
| `claim_dispute` | `findback_claim_dispute` | `utility` | Tidak | `/barang/:id` | `{{1}}` nama barang, `{{2}}` rute internal |
| `sla_reminder` | `findback_sla_reminder` | `utility` | Tidak | `/barang/:id` | `{{1}}` nama barang, `{{2}}` ringkasan SLA, `{{3}}` rute internal |
| `pickup_ready` | `findback_pickup_ready` | `utility` | Tidak | `/barang/:id` | `{{1}}` nama barang, `{{2}}` rute internal |
| `handover_done` | `findback_handover_done` | `utility` | Tidak | `/barang/:id` | `{{1}}` nama barang, `{{2}}` rute internal |
| `deposit_reminder` | `findback_deposit_reminder` | `utility` | Tidak | `/petugas` | `{{1}}` nama barang, `{{2}}` rute internal |
| `chat_message` | `findback_chat_message` | `utility` | Tidak | `/chat` | `{{1}}` konteks percakapan, `{{2}}` rute internal |

## Konfigurasi Provider (`WA_PROVIDER`)

- `WA_PROVIDER=mock` *(default)* — pesan dicatat di tabel `wa_outbox` dan dapat dipantau/disimulasikan melalui halaman `/dev/wa-outbox` (hanya aktif di dev/demo).
- `WA_PROVIDER=cloud_api` — kerangka integrasi Meta WhatsApp Business Cloud API (`WA_CLOUD_PHONE_NUMBER_ID`, `WA_CLOUD_ACCESS_TOKEN`, `WA_CLOUD_API_VERSION=v21.0`, `WA_CLOUD_TEMPLATE_LANG=id`).

## Ditunda ke Tahap P2

- Jam tenang (*quiet hours*)
- Ringkasan berkala (*digest*)
- Webhook status bertanda tangan (*signed webhook verification*)
- Implementasi penuh Meta Cloud API produksi & manajemen template otomatis
