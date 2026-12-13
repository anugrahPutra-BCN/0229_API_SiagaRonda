# SiagaRonda API

Backend REST API aplikasi SiagaRonda: data warga, jadwal ronda, kehadiran,
tukar giliran, catatan kejadian, rekap dan ekspor CSV.

- Repo mobile: `4NIMBelakang_SiagaRonda`
- Repo API: `4NIMBelakang_API_SiagaRonda`

## Teknologi

| Komponen | Teknologi |
|---|---|
| Runtime | Node.js 20+ |
| Framework | Express |
| Database | MySQL 8 |
| Autentikasi | JWT — access token 15 menit, refresh token 7 hari |
| Password | bcrypt (`bcryptjs`) |
| Driver | `mysql2` |
| Zona waktu | WIB (UTC+7) |

## Menjalankan

Prasyarat: Node.js 20+ dan MySQL 8 (atau MariaDB XAMPP).

```bash
npm install
copy .env.example .env    # Windows — isi kredensial DB dan secret JWT
npm run db:setup          # buat skema 5 tabel + seed akun
npm run dev
```

Verifikasi: `GET http://localhost:3000/health` → `{"status":"ok", ...}`

Akun seed:

| Role | Username | Password |
|---|---|---|
| Ketua RT | `ketuart` | `KetuaRT123!` |
| Warga | `warga01`–`warga08` | `Warga123!` |

## Database

Lima tabel MySQL 8 dengan nama kolom persis kamus data SRS B.4.1
(skema lengkap di `db/schema.sql`):

| Tabel | Kolom |
|---|---|
| `users` | `id_user` (PK), `nama`, `username` (unik), `password_hash`, `no_hp`, `alamat_blok`, `role`, `aktif`, `created_at`, `updated_at` (+ kolom teknis sesi `refresh_token_hash`, `refresh_token_expires_at`, `session_version`) |
| `jadwal_ronda` | `id_jadwal` (PK), `tanggal`, `shift`, `status`, `created_at`, `updated_at` (+ wajib FR-JDW-01: `pos`, `peserta_ids`) |
| `kehadiran` | `id_kehadiran` (PK), `id_jadwal` (FK), `id_user` (FK), `status_kehadiran`, `waktu_pencatatan`, `created_at`, `updated_at` |
| `tukar_giliran` | `id_tukar` (PK), `id_jadwal` (FK), `id_pengaju` (FK), `id_pengganti` (FK), `alasan`, `status_pengajuan`, `created_at`, `updated_at` |
| `catatan_kejadian` | `id_catatan` (PK), `id_user` (FK), `judul`, `deskripsi`, `waktu_kejadian`, `nama_file_foto`, `created_at`, `updated_at` |

Hapus jadwal ikut menghapus `kehadiran` dan `tukar_giliran` terkait
(`ON DELETE CASCADE`, FR-JDW-05).

## Status Fitur

| Fitur | FR | Prioritas | Status |
|---|---|---|---|
| Autentikasi & Hak Akses | AUTH-01…12 | High | ✅ API / 📱 Android |
| Manajemen Data Warga | WRG-01…06 | High | ✅ |
| Manajemen Jadwal Ronda | JDW-01…08 | High | ✅ |
| Manajemen Kehadiran | ABS-01…07 | High | ✅ |
| Manajemen Tukar Giliran | TKG-01…09 | High | ✅ |
| Manajemen Catatan Kejadian | CKJ-01…10 | High | ✅ API / 📱 Android |
| Ekspor & Rekap Kehadiran | REK-01…08 | Medium | ✅ API / 📱 Android |

Bagian 📱 Android (repo mobile): refresh otomatis di klien (AUTH-05), menu
per role (AUTH-08), Photo Picker + foto lokal (CKJ-06/07), berkas CSV lokal
(REK-03–05/07), dialog konfirmasi hapus.

## Progress Mingguan

| Pertemuan | Fokus | Status |
|---|---|---|
| 9 | Analisis kebutuhan berdasarkan SRS | ✅ |
| 10 | Perancangan alur use case & hak akses | ✅ |
| 11 | Perancangan ERD & kontrak REST API | ✅ |
| 12 | Penyiapan lingkungan (Node.js, MySQL, Android Studio) | ✅ |
| 13 | Fondasi API: skema, seed, auth, seluruh CRUDS, rekap CSV | ✅ |
| 14 | Integrasi API dengan aplikasi Android (repo mobile) | ⬜ |
| 15 | Pengujian integrasi & perbaikan | ⬜ |
| 16 | Finalisasi, dokumentasi, demo | ⬜ |

## Struktur Repositori

```text
api/
├── db/            # schema.sql, apply-schema.js, seed.js
├── src/
│   ├── config/    # db.js (pool MySQL), env.js, constants.js
│   ├── controllers/   # auth, warga, jadwal, kehadiran, tukar, catatan, rekap
│   ├── middleware/    # auth (JWT + role), error
│   ├── routes/        # routing per grup endpoint
│   ├── utils/         # jwt, datetime, csv, validasi, peserta
│   └── index.js       # Express + /health
├── tests/         # koleksi Thunder Client/Postman, environment, e2e.ps1
├── .env.example
├── package.json
└── README.md
```

## Daftar Endpoint

Path mengikuti SRS B.5; server juga melayani path yang sama tanpa prefix
`/api` (mis. `POST /auth/login`). Semua endpoint selain auth dan health
memerlukan header `Authorization: Bearer <accessToken>`.

Respons: berhasil `{ "status": "ok", "data": {} }`, gagal
`{ "status": "error", "message": "..." }`. Kode `401` autentikasi
menyertakan `code` stabil:

| `code` | Arti | Tindakan klien |
|---|---|---|
| `ACCESS_TOKEN_EXPIRED` | Access token lewat 15 menit | Refresh, lalu ulangi request |
| `SESSION_REVOKED` | Sesi sudah diganti/di-logout | Login ulang |
| `ACCESS_TOKEN_INVALID` | Token rusak/salah tanda tangan | Login ulang |
| `TOKEN_MISSING` | Header tanpa token | Kirim token / ke login |
| `ACCOUNT_INACTIVE` | Akun dinonaktifkan | Login ulang via Ketua RT |

Token disimpan DataStore di aplikasi. Refresh bersifat bergulir dan
rotatif: satu proses refresh dalam satu waktu (*single-flight*), pasangan
token baru disimpan atomik, request asal diulang satu kali. Refresh token
yang hilang (data aplikasi dibersihkan, ganti perangkat, lewat 7 hari)
tidak bisa dipulihkan — server hanya menyimpan hash-nya — sehingga
pengguna login ulang (FR-AUTH-05).

### Auth

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| POST | `/api/auth/login` | Publik | Login username + password |
| POST | `/api/auth/refresh` | Publik | Rotasi refresh token |
| POST | `/api/auth/logout` | Publik | Cabut refresh token di server |
| GET | `/api/auth/me` | Login | Profil pengguna aktif |

### Warga — Ketua RT saja

| Method | Endpoint | Keterangan |
|---|---|---|
| GET | `/api/warga?search=&includeInactive=1` | Daftar + pencarian |
| POST | `/api/warga` | Tambah warga sekaligus akun login |
| GET | `/api/warga/:id` | Detail |
| PUT | `/api/warga/:id` | Ubah data |
| DELETE | `/api/warga/:id` | Hapus / nonaktifkan bila punya riwayat |

### Jadwal Ronda

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/jadwal?tanggal=&shift=&status=&search=` | Ketua RT | Daftar + pencarian |
| GET | `/api/jadwal/saya` | Login | Jadwal milik pengguna |
| GET | `/api/jadwal/:id` | Login | Detail (warga hanya jadwalnya) |
| POST | `/api/jadwal` | Ketua RT | Buat jadwal + peserta |
| PUT | `/api/jadwal/:id` | Ketua RT | Ubah jadwal/peserta |
| DELETE | `/api/jadwal/:id` | Ketua RT | Hapus (cascade ke kehadiran & tukar) |

### Kehadiran

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/kehadiran?jadwalId=&userId=&status=&tanggal=&periode=&search=` | Ketua RT | Daftar + pencarian |
| GET | `/api/kehadiran/jadwal/:jadwalId` | Ketua RT | Peserta jadwal + statusnya |
| GET | `/api/kehadiran/saya?periode=&status=` | Login | Riwayat sendiri |
| GET | `/api/kehadiran/:id` | Ketua RT / pemilik | Detail |
| POST | `/api/kehadiran` | Ketua RT | Catat kehadiran |
| PUT | `/api/kehadiran/:id` | Ketua RT | Ubah kehadiran |
| DELETE | `/api/kehadiran/:id` | Ketua RT | Hapus kehadiran |

### Tukar Giliran

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/tukar-giliran?status=&peran=&jadwalId=&periode=&search=` | Login | Daftar sesuai hak akses |
| GET | `/api/tukar-giliran/kandidat/:jadwalId` | Login | Calon pengganti yang tidak bentrok |
| GET | `/api/tukar-giliran/:id` | Login | Detail pengajuan |
| POST | `/api/tukar-giliran` | Warga | Ajukan tukar |
| PUT | `/api/tukar-giliran/:id` | Warga pengaju | Ubah pengajuan (status masih menunggu) |
| DELETE | `/api/tukar-giliran/:id` | Warga pengaju | Batalkan pengajuan |
| PUT | `/api/tukar-giliran/:id/keputusan` | Calon pengganti | Body `{keputusan: "disetujui"\|"ditolak"}` |

### Catatan Kejadian

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/catatan?search=&periode=&from=&to=&limit=&offset=` | Login | Daftar + pencarian |
| GET | `/api/catatan/:id` | Login | Detail |
| POST | `/api/catatan` | Warga | Buat catatan |
| PUT | `/api/catatan/:id` | Warga pemilik | Ubah catatan |
| DELETE | `/api/catatan/:id` | Warga pemilik | Hapus catatan |

Foto tidak dikirim ke server; API hanya menyimpan `fotoNama`
(FR-CKJ-07/10). Validasi format/ukuran foto dilakukan aplikasi Android.

### Rekap & Ekspor — Ketua RT saja

| Method | Endpoint | Keterangan |
|---|---|---|
| GET | `/api/rekap?periode=YYYY-MM` | Ringkasan per warga |
| GET | `/api/rekap/detail?periode=YYYY-MM` | Rincian penugasan |
| GET | `/api/rekap/export?periode=YYYY-MM` | Isi CSV `rekap_ronda_YYYY-MM.csv`; periode kosong → `404` tanpa berkas (FR-REK-03/08) |

## Alur Ketua RT

Dua role: **Ketua RT** (akun dari seed, FR-AUTH-02) dan **Warga** (akun
dibuat Ketua RT). PJ bukan role aplikasi dan tidak punya akun (SRS 3.4.1).

| Modul | Ketua RT | Warga |
|---|---|---|
| Warga | Tambah (= buat akun), ubah, hapus, cari | — |
| Jadwal | Buat, ubah, hapus, cari | Lihat jadwal miliknya |
| Kehadiran | Catat per peserta, ubah, hapus, cari | Lihat riwayat sendiri |
| Tukar Giliran | Lihat & cari seluruh pengajuan | Ajukan/ubah/batalkan; calon pengganti memutuskan |
| Catatan | Lihat & cari semua catatan | Buat/ubah/hapus catatan miliknya (+ foto lokal) |
| Rekap | Lihat per periode, ekspor CSV | — |

## Validasi

| Modul | Aturan utama | Gagal |
|---|---|---|
| Auth | Username & password wajib; token valid dan sesi aktif | `400` / `401` |
| Warga | Nama ≤100; username 3–50 (huruf, angka, titik, garis bawah) dan unik; kata sandi 8–100; no. HP ≤20; alamat/blok ≤150 | `400` / `409` |
| Jadwal | Tanggal `YYYY-MM-DD` dan tidak sebelum hari ini (WIB); shift & status dari enum; pos ≤100; minimal 1 peserta warga aktif; peserta tidak bentrok pada tanggal + shift yang sama | `400` / `409` |
| Kehadiran | ID jadwal/warga bilangan bulat positif; status dari enum; hanya peserta jadwal; satu catatan per warga per jadwal | `400` / `409` |
| Tukar Giliran | Alasan wajib ≤500; jadwal milik pengaju, berstatus `terjadwal`, belum lewat; pengganti ≠ pengaju, warga aktif, tidak bentrok; satu pengajuan `menunggu` per jadwal per pengaju; keputusan hanya calon pengganti, nilai `disetujui`/`ditolak` | `400` / `403` / `409` |
| Catatan | Judul ≤150; deskripsi ≤5000; waktu kejadian berformat tanggal + jam valid; nama berkas foto hanya huruf/angka/titik/garis bawah/tanda hubung | `400` |
| Rekap | Periode format `YYYY-MM` | `400` / `404` bila kosong |
| Global | Role tidak sesuai `403`; ID di path harus bilangan bulat > 0; body JSON ≤ 1 MB; route tidak dikenal `404` | `400`–`404` |

## Keputusan Desain

| Topik | Keputusan | Dasar |
|---|---|---|
| Peserta jadwal | Array ID warga pada kolom JSON `jadwal_ronda.peserta_ids`, divalidasi service layer | Kamus B.4.1 tidak memuat kolom penugasan; FR-JDW-01 mewajibkan penugasan; tabel tetap lima |
| Sesi token | Satu sesi aktif per akun; klaim `ver` dicocokkan dengan `users.session_version` sehingga token sesi lama langsung `401` | FR-AUTH-05/06, NFR-SEC-07 |
| Persetujuan tukar | Oleh **calon pengganti**; Ketua RT hanya memantau | FR-TKG-05/08, SRS B.5 no. 21 |
| Hapus warga | Ditolak bila punya jadwal mendatang; bila punya riwayat, akun dinonaktifkan (`aktif=0`) | FR-WRG-04, SRS 3.2.2 langkah 8 |
| Status kehadiran | `hadir`, `izin`, `sakit`, `tidak_hadir` | SRS tidak merinci nilai enum |
| Foto & CSV | Hanya nama berkas/isi CSV yang melintasi API; berkas fisik di storage lokal perangkat | FR-CKJ-07, FR-REK-03 |

## Pengujian

Dua cara (keduanya butuh database ter-reset dulu: `npm run db:setup`):

1. **Thunder Client / Postman** — impor `tests/SiagaRonda.postman_collection.json`
   dan `tests/SiagaRonda.postman_environment.json`, pilih environment-nya,
   jalankan folder **01–09 berurutan** (72 request; folder 01 mengisi token,
   ID, dan tanggal uji otomatis). `401` setelah 15 menit itu normal
   (FR-AUTH-12) — refresh cepat ada di folder 01 nomor 06/09/10/11.
2. **PowerShell** — `npm run test:e2e` (66 skenario; hasil terakhir: lulus semua).
