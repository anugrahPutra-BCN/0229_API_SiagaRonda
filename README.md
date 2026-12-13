# SiagaRonda API

Backend REST API untuk aplikasi SiagaRonda — pengelolaan data warga, jadwal ronda,
kehadiran, tukar giliran, catatan kejadian, serta rekap dan ekspor CSV.

- **Repo mobile:** `4NIMBelakang_SiagaRonda`
- **Repo API:** `4NIMBelakang_API_SiagaRonda`

## Teknologi

| Komponen | Teknologi |
|---|---|
| Runtime | Node.js 20+ |
| Framework | Express |
| Database | MySQL 8 (dikembangkan dengan MySQL/MariaDB XAMPP) |
| Autentikasi | JWT access token 15 menit + refresh token 7 hari |
| Password | bcrypt (`bcryptjs`) |
| Driver | `mysql2` |
| Zona waktu | WIB (UTC+7) |

## Database (SRS B.4.1)

Lima tabel MySQL 8, nama kolom persis kamus data SRS B.4.1 (skema: `db/schema.sql`):

| Tabel | Kolom |
|---|---|
| `users` | `id_user` (PK), `nama`, `username` (unik), `password_hash`, `no_hp`, `alamat_blok`, `role`, `aktif`, `created_at`, `updated_at` (+ teknis sesi: `refresh_token_hash`, `refresh_token_expires_at`, `session_version`) |
| `jadwal_ronda` | `id_jadwal` (PK), `tanggal`, `shift`, `status`, `created_at`, `updated_at` (+ wajib FR-JDW-01: `pos`, `peserta_ids`) |
| `kehadiran` | `id_kehadiran` (PK), `id_jadwal` (FK), `id_user` (FK), `status_kehadiran`, `waktu_pencatatan`, `created_at`, `updated_at` |
| `tukar_giliran` | `id_tukar` (PK), `id_jadwal` (FK), `id_pengaju` (FK), `id_pengganti` (FK), `alasan`, `status_pengajuan`, `created_at`, `updated_at` |
| `catatan_kejadian` | `id_catatan` (PK), `id_user` (FK), `judul`, `deskripsi`, `waktu_kejadian`, `nama_file_foto`, `created_at`, `updated_at` |

Hapus jadwal ikut menghapus `kehadiran` dan `tukar_giliran`-nya (`ON DELETE CASCADE`, FR-JDW-05).
Alasan kolom tambahan di luar kamus ada di *Keputusan Desain* di bawah.

## Status Fitur

Diperbarui setiap minggu. Status: ⬜ belum · 🟡 berjalan · ✅ selesai.

| Fitur | FR | Prioritas | Status |
|---|---|---|---|
| Autentikasi & Hak Akses | AUTH-01…12 | High | ✅ API / 📱 Android |
| Manajemen Data Warga | WRG-01…06 | High | ✅ |
| Manajemen Jadwal Ronda | JDW-01…08 | High | ✅ |
| Manajemen Kehadiran | ABS-01…07 | High | ✅ |
| Manajemen Tukar Giliran | TKG-01…09 | High | ✅ |
| Manajemen Catatan Kejadian | CKJ-01…10 | High | ✅ API / 📱 Android |
| Ekspor & Rekap Kehadiran | REK-01…08 | Medium | ✅ API / 📱 Android |

> Bagian 📱 Android dikerjakan di repo mobile sesuai SRS: refresh otomatis
> di klien (AUTH-05), menu per role (AUTH-08), Photo Picker + foto lokal
> (CKJ-06/07), dan berkas CSV lokal (REK-03–05/07). Dialog konfirmasi
> hapus juga di Android (server hanya menyediakan endpoint-nya).

## Alur Ketua RT (ringkas)

Dua role aplikasi: **Ketua RT** (`ketua_rt`, akun dari seed — FR-AUTH-02) dan
**Warga** (`warga`, akun dibuat Ketua RT). PJ bukan role aplikasi dan tidak
punya akun (SRS 3.4.1).

| Modul | Ketua RT | Warga |
|---|---|---|
| Data Warga | Tambah (= buat akun), ubah, hapus, cari — hanya Ketua RT (WRG-01…06) | — |
| Jadwal Ronda | Buat (tanggal ≥ hari ini, shift, pos, ≥1 warga), ubah, hapus, cari (JDW-01/02/04/05/07) | Lihat jadwal miliknya (JDW-03) |
| Kehadiran | Catat per peserta jadwal, ubah, hapus, cari (ABS-01/02/04/05/06) | Lihat riwayat sendiri (ABS-03) |
| Tukar Giliran | **Lihat & cari seluruh pengajuan saja** — keputusan ada di calon pengganti (TKG-02/07/08) | Ajukan/ubah/batalkan; calon pengganti menyetujui/menolak via `PUT /tukar-giliran/:id/keputusan` (TKG-01/03/04/05) |
| Catatan Kejadian | Lihat & cari semua catatan; tidak membuat/mengubah/menghapus (CKJ-02/10) | Buat/ubah/hapus catatan miliknya + foto lokal (CKJ-01/03/04/09) |
| Rekap & Ekspor | Lihat rekap per periode, ekspor CSV (REK-01…08) | — |

Sesi berlaku sama untuk kedua role: login → access token 15 menit +
refresh token 7 hari → refresh otomatis oleh aplikasi → logout mencabut
token di server (aturan refresh di bagian *Daftar Endpoint* di bawah).

## Progress Mingguan (Pertemuan 9–16)

| Pertemuan | Minggu | Fokus | Status |
|---|---|---|---|
| 9 | — | Analisis kebutuhan berdasarkan SRS | ✅ |
| 10 | — | Perancangan alur use case & hak akses | ✅ |
| 11 | — | Perancangan ERD & kontrak REST API | ✅ |
| 12 | — | Penyiapan lingkungan (Node.js, MySQL, Android Studio) | ✅ |
| 13 | 13 | Fondasi API: skema, seed, auth, seluruh CRUDS, rekap CSV | ✅ |
| 14 | 14 | Integrasi API dengan aplikasi Android (repo mobile) | ⬜ |
| 15 | 15 | Pengujian integrasi & perbaikan | ⬜ |
| 16 | 16 | Finalisasi, dokumentasi, demo | ⬜ |

> Catatan: entri pertemuan 9–12 merupakan fase analisis & desain (dokumen SRS,
> ERD, dan kontrak API). Sesuaikan dengan aktivitas aktual bila berbeda.

### Log Minggu 13

| Hari | Fokus | Status |
|---|---|---|
| 1 | Skema database, seed, skeleton Express, ERD | ✅ |
| 2 | Login, refresh (rotasi), logout (revoke), `/me`, middleware JWT + role | ✅ |
| 3 | CRUDS Warga, Jadwal Ronda, dan Kehadiran | ✅ |
| 4 | Tukar Giliran, Catatan Kejadian, Rekap CSV, pengujian end-to-end | ✅ |

## Struktur Repositori

```text
api/
├── db/
│   ├── schema.sql        # 5 tabel + foreign key + unique constraint
│   ├── apply-schema.js   # npm run db:schema
│   └── seed.js           # npm run db:seed
├── src/
│   ├── config/
│   │   ├── db.js         # connection pool MySQL (WIB)
│   │   ├── env.js        # konfigurasi dari environment
│   │   └── constants.js  # konstanta domain (shift/status)
│   ├── controllers/      # auth, warga, jadwal, kehadiran, tukar, catatan, rekap
│   ├── middleware/
│   │   ├── auth.js       # authenticate + authorize(role)
│   │   └── error.js      # 404 + error handler
│   ├── routes/           # pemetaan endpoint per grup
│   ├── utils/            # JWT, tanggal, CSV, validasi, peserta, error
│   └── index.js          # Express + /health
├── tests/
│   ├── SiagaRonda.postman_collection.json
│   ├── SiagaRonda.postman_environment.json
│   ├── build-collection.js
│   ├── e2e.ps1           # uji end-to-end 66 skenario
├── .env.example
├── package.json
└── README.md
```

## Cara Menjalankan

### 1. Database

Pilihan A — XAMPP (dipakai saat pengembangan):

1. Jalankan **MySQL** dari XAMPP Control Panel.
2. Pada `.env`, gunakan `DB_USER=root` dan `DB_PASSWORD=` (default XAMPP).

Pilihan B — MySQL 8 lokal: sesuaikan `DB_HOST`, `DB_PORT`, `DB_USER`,
`DB_PASSWORD` di `.env`.

### 2. Backend

```bash
npm install
copy .env.example .env     # Windows
npm run db:setup           # schema + seed
npm run dev
```

Verifikasi:

```bash
curl http://localhost:3000/health
curl http://localhost:3000/health/db
```

### Akun seed

| Role | Username | Password default |
|---|---|---|
| Ketua RT | `ketuart` | `KetuaRT123!` |
| Warga | `warga01` … `warga08` | `Warga123!` |

> Ganti password default sebelum demo/pengumpulan.

## Daftar Endpoint

Semua endpoint selain auth dan health memerlukan header
`Authorization: Bearer <accessToken>`.

Format respons: berhasil `{ "status": "ok", "message": "opsional", "data": {} }`,
gagal `{ "status": "error", "message": "..." }` dengan kode HTTP
200/201/400/401/403/404/409/500. Khusus `401` autentikasi menyertakan `code`:

| `code` | Arti | Tindakan klien |
|---|---|---|
| `TOKEN_MISSING` | Header tanpa Bearer token | Kirim token / ke login |
| `ACCESS_TOKEN_EXPIRED` | Lewat 15 menit | Refresh, lalu ulangi request |
| `ACCESS_TOKEN_INVALID` | Token rusak/salah tanda tangan | Hapus token, ke login |
| `SESSION_REVOKED` | Sesi sudah di-refresh/di-logout | Hapus token, ke login |
| `ACCOUNT_INACTIVE` | Akun dinonaktifkan | Hapus token, ke login |

Aturan refresh di aplikasi: refresh proaktif sebelum access token habis,
satu proses refresh dalam satu waktu (*single-flight*), simpan pasangan
token baru secara atomik, ulangi request asal **satu kali**. Refresh token
yang hilang/terhapus (data aplikasi dibersihkan, ganti perangkat, lewat
7 hari) tidak bisa dipulihkan — server hanya menyimpan hash-nya — jadi
pengguna **login ulang** (FR-AUTH-05). Lupa kata sandi warga diatasi Ketua
RT lewat `PUT /api/warga/:id`; lupa kata sandi Ketua RT tidak diatur SRS
(hanya via `npm run db:seed -- --reset` oleh operator server).

> Nama path mengikuti SRS B.5. Server juga melayani path yang sama **tanpa**
> prefix `/api` (mis. `POST /auth/login`, `PUT /tukar-giliran/:id/keputusan`)
> persis seperti tertulis di SRS; tabel di bawah memakai bentuk `/api/...`.

### Auth

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| POST | `/api/auth/login` | Publik | Login username + password |
| POST | `/api/auth/refresh` | Publik | Rotasi refresh token |
| POST | `/api/auth/logout` | Publik | Mencabut refresh token |
| GET | `/api/auth/me` | Login | Profil pengguna aktif |

### Warga

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/warga` | Ketua RT | Daftar + pencarian warga (`?search=…&includeInactive=1`) |
| POST | `/api/warga` | Ketua RT | Tambah warga sekaligus akun login |
| GET | `/api/warga/:id` | Ketua RT | Detail warga |
| PUT | `/api/warga/:id` | Ketua RT | Ubah data warga |
| DELETE | `/api/warga/:id` | Ketua RT | Hapus/nonaktifkan warga |

### Jadwal Ronda

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/jadwal?tanggal=&shift=&status=&search=` | Ketua RT | Daftar + pencarian jadwal |
| GET | `/api/jadwal/saya` | Login | Jadwal milik warga yang login |
| GET | `/api/jadwal/:id` | Login | Detail jadwal (warga hanya jadwalnya) |
| POST | `/api/jadwal` | Ketua RT | Buat jadwal + peserta |
| PUT | `/api/jadwal/:id` | Ketua RT | Ubah jadwal/peserta |
| DELETE | `/api/jadwal/:id` | Ketua RT | Hapus jadwal (cascade) |

### Kehadiran

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/kehadiran?jadwalId=&userId=&status=&tanggal=&periode=&search=` | Ketua RT | Daftar + pencarian kehadiran |
| GET | `/api/kehadiran/jadwal/:jadwalId` | Ketua RT | Peserta jadwal + status kehadiran |
| GET | `/api/kehadiran/saya?periode=&status=` | Login | Riwayat kehadiran sendiri |
| GET | `/api/kehadiran/:id` | Ketua RT / pemilik | Detail kehadiran |
| POST | `/api/kehadiran` | Ketua RT | Catat kehadiran |
| PUT | `/api/kehadiran/:id` | Ketua RT | Ubah kehadiran |
| DELETE | `/api/kehadiran/:id` | Ketua RT | Hapus kehadiran |

### Tukar Giliran

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/tukar-giliran?status=&peran=&jadwalId=&periode=&search=` | Login | Daftar sesuai hak akses |
| GET | `/api/tukar-giliran/kandidat/:jadwalId` | Login | Calon pengganti yang tidak bentrok |
| GET | `/api/tukar-giliran/:id` | Login | Detail pengajuan |
| POST | `/api/tukar-giliran` | Warga | Ajukan tukar giliran |
| PUT | `/api/tukar-giliran/:id` | Warga pengaju | Ubah pengajuan selama menunggu |
| DELETE | `/api/tukar-giliran/:id` | Warga pengaju | Batalkan pengajuan |
| PUT | `/api/tukar-giliran/:id/keputusan` | Calon pengganti | Body `{keputusan: disetujui/ditolak}`; setujui memindahkan penugasan |

### Catatan Kejadian

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/catatan?search=&periode=&from=&to=&limit=&offset=` | Login | Daftar + pencarian catatan |
| GET | `/api/catatan/:id` | Login | Detail catatan |
| POST | `/api/catatan` | Warga | Buat catatan |
| PUT | `/api/catatan/:id` | Warga pemilik | Ubah catatan |
| DELETE | `/api/catatan/:id` | Warga pemilik | Hapus catatan |

> Foto tidak dikirim ke server. API hanya menyimpan `fotoNama`; berkas foto
> disimpan pada penyimpanan lokal perangkat pembuat (FR-CKJ-07/10).

### Rekap & Ekspor

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/rekap?periode=YYYY-MM` | Ketua RT | Ringkasan + rekap per warga |
| GET | `/api/rekap/detail?periode=YYYY-MM` | Ketua RT | Rincian penugasan dan kehadiran |
| GET | `/api/rekap/export?periode=YYYY-MM` | Ketua RT | Unduh CSV `rekap_ronda_YYYY-MM.csv` |

> Berkas CSV disimpan aplikasi Android pada penyimpanan lokal perangkat
> (FR-REK-03). API hanya menghasilkan isi CSV. Periode tanpa data menghasilkan
> **404** dengan pesan, sehingga aplikasi tidak membuat berkas kosong (FR-REK-08).

## Keputusan Desain

| Topik | Keputusan |
|---|---|
| Jumlah tabel | **Lima** sesuai SRS B.4.1: `users`, `jadwal_ronda`, `kehadiran`, `tukar_giliran`, `catatan_kejadian` |
| Peserta jadwal | Array ID warga pada kolom JSON `jadwal_ronda.peserta_ids`; validasi dan anti-bentrok dilakukan service layer (FR-JDW-01/03/06/08, FR-TKG-06) |
| Sesi refresh token | Satu sesi aktif per akun pada kolom `users.refresh_token_hash` dan `users.refresh_token_expires_at`; logout mencabut token (FR-AUTH-05/06) |
| Pencabutan access token | Setiap token membawa klaim `ver` yang dicocokkan dengan `users.session_version`; login/refresh/logout/ganti password menaikkan versi sehingga token sesi lama langsung `401` (SEC-07) |
| Persetujuan tukar giliran | Dilakukan **calon pengganti**; Ketua RT hanya memantau (FR-TKG-05/08) |
| Pembatalan tukar | Baris pengajuan dihapus selama status `menunggu` (FR-TKG-04) |
| Status kehadiran | `hadir`, `izin`, `sakit`, `tidak_hadir` (SRS tidak merinci nilai) |
| Hapus warga | Ditolak bila masih punya jadwal mendatang; jika punya riwayat, dinonaktifkan (`aktif=0`) |
| Foto catatan | Hanya nama berkas disimpan di database; foto tetap di perangkat |
| Zona waktu | Seluruh tanggal/jam memakai WIB (UTC+7) |

## Pengujian

Pengujian end-to-end manual mencakup **66 skenario** pada seluruh grup endpoint:
login, rotasi refresh token, pencabutan access token lama, guard role, CRUDS
warga/jadwal/kehadiran, bentrok jadwal, alur persetujuan tukar giliran, hak
milik catatan, rekap, ekspor CSV, cascade delete, dan logout. Hasil terakhir:
**66 lulus**.

Dua cara menjalankan:

1. **Thunder Client / Postman** (format Postman v2.1) — reset database dulu
   (`npm run db:setup`, agar ID seed sesuai), impor
   [`tests/SiagaRonda.postman_collection.json`](tests/SiagaRonda.postman_collection.json)
   dan [`tests/SiagaRonda.postman_environment.json`](tests/SiagaRonda.postman_environment.json),
   pilih environment-nya, lalu jalankan folder **01–09 berurutan**. Folder 01
   mengisi token, ID, dan tanggal uji otomatis. Pesan `401` setelah 15 menit
   itu normal (FR-AUTH-12): jalankan refresh cepat folder 01 (nomor 06/09/10/11)
   atau ulangi folder 01.
2. **PowerShell** — `npm run test:e2e` (server dijalankan otomatis).

Contoh body yang bisa langsung dijalankan ada di koleksi Thunder Client;
daftar method + path lengkap ada di tabel *Daftar Endpoint* di dokumen ini.

## Konvensi Commit

`tipe(scope): deskripsi` — contoh: `feat(auth): tambah endpoint login`.

Tipe: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`.
