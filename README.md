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
# 1. Impor skema ke MySQL (membuat database `siagaronda` + 5 tabel):
#    phpMyAdmin: tab SQL/Import → pilih db/schema.sql, atau lewat CLI:
mysql -u root < db/schema.sql

# 2. Siapkan dan jalankan aplikasi:
npm install
copy .env.example .env    # Windows — isi kredensial DB dan secret JWT
npm run db:seed           # akun ketuart + warga01–warga08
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

## Progress Mingguan

| Pertemuan | Minggu | Fokus | Status |
|---|---|---|---|
| 9 | — | Analisis kebutuhan berdasarkan SRS | ✅ |
| 10 | — | Perancangan alur use case & hak akses | ✅ |
| 11 | — | Perancangan ERD & kontrak REST API | ✅ |
| 12 | 12 | Penyiapan lingkungan; fondasi API: skema, seed, auth, seluruh CRUDS, rekap CSV, uji end-to-end (6 Des) | ✅ |
| 13 | 13 | Penyempurnaan sesuai SRS: refactor tepat 5 tabel, hardening token, penyelarasan nama kolom dan endpoint B.5 (8 & 13 Des) | ✅ |
| 14 | 14 | Integrasi API dengan aplikasi Android (repo mobile) | ⬜ |
| 15 | 15 | Pengujian integrasi & perbaikan | ⬜ |
| 16 | 16 | Finalisasi, dokumentasi, demo | ⬜ |

## Struktur Repositori

```text
api/
├── db/
│   ├── schema.sql
│   └── seed.js
├── src/
│   ├── config/
│   │   ├── constants.js
│   │   ├── db.js
│   │   └── env.js
│   ├── controllers/
│   │   ├── auth.controller.js
│   │   ├── catatan.controller.js
│   │   ├── jadwal.controller.js
│   │   ├── kehadiran.controller.js
│   │   ├── rekap.controller.js
│   │   ├── tukar.controller.js
│   │   └── warga.controller.js
│   ├── middleware/
│   │   ├── auth.js
│   │   └── error.js
│   ├── routes/
│   │   ├── auth.routes.js
│   │   ├── catatan.routes.js
│   │   ├── jadwal.routes.js
│   │   ├── kehadiran.routes.js
│   │   ├── rekap.routes.js
│   │   ├── tukar.routes.js
│   │   └── warga.routes.js
│   ├── utils/
│   │   ├── async-handler.js
│   │   ├── csv.js
│   │   ├── datetime.js
│   │   ├── http-error.js
│   │   ├── jwt.js
│   │   ├── peserta.js
│   │   └── validate.js
│   └── index.js
├── .env.example
├── .gitignore
├── package-lock.json
├── package.json
└── README.md
```

| Folder / Berkas | Fungsi |
|---|---|
| `db/` | Skema database dan data awal |
| `db/schema.sql` | Definisi 5 tabel MySQL sesuai SRS B.4.1 (foreign key, unique constraint); diimpor manual ke MySQL saat penyiapan awal (phpMyAdmin atau CLI) |
| `db/seed.js` | Membuat akun awal: 1 Ketua RT (`ketuart`) dan 8 warga (`warga01`–`warga08`); `npm run db:seed`, tambah `-- --reset` untuk mengatur ulang kata sandi seed |
| `src/config/` | Konfigurasi terpusat (tidak ada nilai tersebar di kode) |
| `src/config/db.js` | Connection pool MySQL (`mysql2`) dengan zona waktu WIB per koneksi |
| `src/config/env.js` | Pembacaan `.env`: port, secret JWT, masa berlaku token, biaya bcrypt |
| `src/config/constants.js` | Konstanta domain: daftar shift dan status (jadwal, kehadiran, tukar) beserta label tampilannya |
| `src/controllers/` | Logika bisnis per modul: validasi input, query database, transaksi, dan pembentukan respons |
| `src/controllers/auth.controller.js` | Login, refresh token (rotasi), logout (pencabutan token di server) |
| `src/controllers/warga.controller.js` | CRUDS data warga + akun login warga; daftar dasar untuk role warga |
| `src/controllers/jadwal.controller.js` | CRUDS jadwal ronda, validasi peserta dan anti-bentrok tanggal + shift |
| `src/controllers/kehadiran.controller.js` | Pencatatan, perubahan, penghapusan, dan daftar kehadiran (Ketua RT: semua; warga: miliknya) |
| `src/controllers/tukar.controller.js` | Pengajuan tukar giliran, perubahan/pembatalan oleh pengaju, keputusan oleh calon pengganti (transaksi penggantian peserta + kehadiran) |
| `src/controllers/catatan.controller.js` | CRUDS catatan kejadian; hanya menyimpan nama berkas foto |
| `src/controllers/rekap.controller.js` | Rekap kehadiran per periode (JSON) dan isi CSV untuk `format=csv` |
| `src/routes/` | Pemetaan method + path ke controller, beserta pemasangan middleware autentikasi/role per endpoint; satu berkas per kelompok (auth, warga, jadwal, kehadiran, tukar, catatan, rekap) |
| `src/middleware/` | Pemrosesan request lintas endpoint |
| `src/middleware/auth.js` | `authenticate`: verifikasi JWT dan pencocokan versi sesi; `authorize`: batas role (Ketua RT / Warga) |
| `src/middleware/error.js` | Handler endpoint tidak dikenal (404) dan error handler terpusat (respons JSON) |
| `src/utils/` | Helper bersama yang dipakai banyak controller |
| `src/utils/jwt.js` | Penandatanganan/verifikasi access & refresh token, hash token (SHA-256) |
| `src/utils/datetime.js` | Format dan validasi tanggal/periode dalam WIB |
| `src/utils/validate.js` | Validasi input: `parseId`, `requireText`/`optionalText`, `requireEnum` |
| `src/utils/peserta.js` | Normalisasi dan parsing daftar peserta jadwal (`peserta_ids`) |
| `src/utils/csv.js` | Perakitan teks CSV (termasuk escaping) untuk ekspor rekap |
| `src/utils/http-error.js` | Kelas error HTTP agar controller cukup melempar status + pesan |
| `src/utils/async-handler.js` | Pembungkus try/catch untuk handler async |
| `src/index.js` | Entry point Express: CORS, parsing JSON, endpoint `/health`, dan pemasangan semua route (dengan dan tanpa prefix `/api`) |
| `package.json` | Dependensi proyek dan skrip npm (`start`, `dev`, `db:seed`) |
| `package-lock.json` | Kunci versi dependensi persis hasil `npm install` |
| `.env.example` | Contoh variabel lingkungan yang wajib diisi (tanpa nilai asli) |
| `.env` | Nilai lingkungan asli milik pengembang lokal; tidak masuk git (lihat `.gitignore`) |
| `.gitignore` | Berkas/folder yang dikecualikan dari git (`node_modules/`, `.env`, log) |
| `README.md` | Dokumentasi repo ini |

## Daftar Endpoint

Tabel memakai path persis SRS B.5; server juga melayani path yang sama
dengan prefix `/api` (mis. `/api/auth/login`). Semua endpoint selain auth dan health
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

Daftar endpoint mengikuti SRS B.5:

| No | Kelompok | Method | Endpoint | Keterangan |
|---|---|---|---|---|
| 1 | Autentikasi | POST | `/auth/login` | Melakukan login pengguna menggunakan username dan password |
| 2 | Autentikasi | POST | `/auth/refresh` | Memperbarui access token menggunakan refresh token |
| 3 | Autentikasi | POST | `/auth/logout` | Melakukan logout dan mencabut refresh token pengguna dari server |
| 4 | Manajemen Warga | GET | `/warga` | Mengambil dan menampilkan daftar warga yang terdaftar dalam aplikasi |
| 5 | Manajemen Warga | GET | `/warga/:id` | Mengambil detail data warga berdasarkan ID warga |
| 6 | Manajemen Warga | POST | `/warga` | Menambahkan data warga baru ke dalam sistem |
| 7 | Manajemen Warga | PUT | `/warga/:id` | Memperbarui data warga berdasarkan ID warga |
| 8 | Manajemen Warga | DELETE | `/warga/:id` | Menghapus data warga berdasarkan ID warga |
| 9 | Manajemen Jadwal Ronda | GET | `/jadwal` | Mengambil dan menampilkan seluruh jadwal ronda |
| 10 | Manajemen Jadwal Ronda | GET | `/jadwal/:id` | Mengambil detail jadwal ronda berdasarkan ID jadwal |
| 11 | Manajemen Jadwal Ronda | POST | `/jadwal` | Menambahkan jadwal ronda baru beserta warga yang ditugaskan |
| 12 | Manajemen Jadwal Ronda | PUT | `/jadwal/:id` | Memperbarui informasi jadwal ronda berdasarkan ID jadwal |
| 13 | Manajemen Jadwal Ronda | DELETE | `/jadwal/:id` | Menghapus jadwal ronda beserta data penugasan dan data terkait sesuai ketentuan sistem |
| 14 | Manajemen Kehadiran | GET | `/kehadiran` | Mengambil dan menampilkan data kehadiran warga dalam kegiatan ronda |
| 15 | Manajemen Kehadiran | POST | `/kehadiran` | Mencatat kehadiran warga berdasarkan jadwal ronda |
| 16 | Manajemen Kehadiran | PUT | `/kehadiran/:id` | Memperbarui data kehadiran berdasarkan ID kehadiran |
| 17 | Manajemen Kehadiran | DELETE | `/kehadiran/:id` | Menghapus data kehadiran berdasarkan ID kehadiran |
| 18 | Manajemen Tukar Giliran | GET | `/tukar-giliran` | Mengambil dan menampilkan data pengajuan tukar giliran |
| 19 | Manajemen Tukar Giliran | POST | `/tukar-giliran` | Mengajukan permintaan tukar giliran dengan memilih warga pengganti dan mengisi alasan pengajuan |
| 20 | Manajemen Tukar Giliran | PUT | `/tukar-giliran/:id` | Memperbarui pengajuan tukar giliran oleh pengaju selama status masih menunggu persetujuan |
| 21 | Manajemen Tukar Giliran | PUT | `/tukar-giliran/:id/keputusan` | Menyetujui atau menolak pengajuan tukar giliran oleh warga calon pengganti |
| 22 | Manajemen Tukar Giliran | DELETE | `/tukar-giliran/:id` | Membatalkan pengajuan tukar giliran oleh pengaju selama status masih menunggu persetujuan |
| 23 | Manajemen Catatan Kejadian | GET | `/catatan` | Mengambil dan menampilkan seluruh catatan kejadian yang dilaporkan warga |
| 24 | Manajemen Catatan Kejadian | GET | `/catatan/:id` | Mengambil detail catatan kejadian berdasarkan ID catatan |
| 25 | Manajemen Catatan Kejadian | POST | `/catatan` | Menambahkan catatan kejadian beserta judul, deskripsi, waktu kejadian, dan foto |
| 26 | Manajemen Catatan Kejadian | PUT | `/catatan/:id` | Memperbarui catatan kejadian berdasarkan ID catatan |
| 27 | Manajemen Catatan Kejadian | DELETE | `/catatan/:id` | Menghapus catatan kejadian berdasarkan ID catatan |
| 28 | Rekap Kehadiran | GET | `/rekap?periode=YYYY-MM` | Mengambil data rekap kehadiran berdasarkan periode bulan dan tahun yang ditentukan |


## Contoh JSON

Token ditulis `eyJ...` sebagai singkatan. Semua request ber-token memakai
header `Authorization: Bearer <accessToken>`, kecuali login dan refresh.

### Login — `POST /auth/login`

Request:

```json
{ "username": "warga01", "password": "Warga123!" }
```

Response `200`:

```json
{
  "status": "ok",
  "data": {
    "tokenType": "Bearer",
    "accessToken": "eyJ...",
    "refreshToken": "eyJ...",
    "expiresIn": 900,
    "refreshExpiresIn": 604800,
    "user": {
      "id": 2,
      "nama": "Budi Santoso",
      "username": "warga01",
      "no_hp": "081200000002",
      "alamat": "Blok A No. 1",
      "role": "warga"
    }
  }
}
```

### Refresh & Logout

`POST /auth/refresh` dan `POST /auth/logout` sama-sama mengirim
`{ "refreshToken": "eyJ..." }`. Refresh membalas pasangan token baru
(bentuk sama seperti login); logout membalas `{ "status": "ok", "message": "Logout berhasil." }`.

### Warga — `POST /warga` (Ketua RT)

Request:

```json
{
  "nama": "Budi Santoso",
  "username": "warga01",
  "password": "Warga123!",
  "noHp": "081200000002",
  "alamat": "Blok A No. 1"
}
```

Response `201`: `{ "status": "ok", "message": "Data warga dan akun login berhasil dibuat.", "data": { "id": 2, "nama": "Budi Santoso", "username": "warga01", "noHp": "081200000002", "alamat": "Blok A No. 1", "role": "warga" } }`

Item pada `GET /warga` menambah `isActive`, `createdAt`, `updatedAt`.
Sebagai warga, `GET /warga` hanya mengembalikan `{ "id", "nama", "username" }`.

### Jadwal — `POST /jadwal` (Ketua RT)

Request:

```json
{
  "tanggal": "2026-12-20",
  "shift": "shift_1",
  "pos": "Pos Utama",
  "peserta": [2, 4]
}
```

Response `201`:

```json
{
  "status": "ok",
  "message": "Jadwal ronda berhasil dibuat.",
  "data": {
    "id": 1,
    "tanggal": "2026-12-20",
    "shift": "shift_1",
    "shiftLabel": "Shift 1 (21.00–24.00)",
    "pos": "Pos Utama",
    "status": "terjadwal",
    "peserta": [
      { "userId": 2, "nama": "Budi Santoso", "username": "warga01", "noHp": "081200000002" }
    ],
    "createdAt": "2026-12-13 08:00:00",
    "updatedAt": "2026-12-13 08:00:00"
  }
}
```

### Kehadiran — `POST /kehadiran` (Ketua RT)

Request:

```json
{ "jadwalId": 1, "userId": 2, "status": "hadir" }
```

Response `201`: `{ "status": "ok", "message": "Kehadiran berhasil dicatat.", "data": { "id": 1, "jadwalId": 1, "userId": 2, "status": "hadir" } }`

Item pada `GET /kehadiran` menambah `statusLabel`, `waktuPencatatan`,
`tanggal`, `shift`, `pos`, `jadwalStatus`, dan `warga {id, nama, username}`.

### Tukar Giliran — `POST /tukar-giliran` dan keputusan

Request pengajuan (Warga pengaju):

```json
{ "jadwalId": 1, "penggantiId": 3, "alasan": "Ada acara keluarga" }
```

Request keputusan (oleh calon pengganti) — sama untuk setuju maupun tolak:

```json
{ "keputusan": "disetujui" }
```

```json
{ "keputusan": "ditolak" }
```

Response pengajuan berisi `id`, `jadwalId`, `pengajuId`, `penggantiId`,
`alasan`, `status` (`menunggu`/`disetujui`/`ditolak`), ringkasan `jadwal`,
`pengaju`, `pengganti`, serta `createdAt`/`updatedAt`.

### Catatan — `POST /catatan` (Warga)

Request:

```json
{
  "judul": "Lampu pos mati",
  "deskripsi": "Lampu penerangan pos depan padam sejak pukul 22.00.",
  "waktuKejadian": "2026-12-20 22:30:00",
  "fotoNama": "foto_001.jpg"
}
```

Respons `201` mengembalikan data catatan yang sama beserta
`userId`, `tanggalKejadian`, `pemilik {id, nama, username}`, dan `isMine`.
`400` bila `waktuKejadian` tidak valid atau `fotoNama` berisi path
(mis. `../../etc/passwd`).

### Rekap — `GET /rekap?periode=2026-12` (Ketua RT)

```json
{
  "status": "ok",
  "data": {
    "periode": "2026-12",
    "data": [
      {
        "userId": 2,
        "nama": "Budi Santoso",
        "username": "warga01",
        "totalTugas": 4,
        "hadir": 3,
        "izin": 1,
        "sakit": 0,
        "tidakHadir": 0,
        "belumDicatat": 1,
        "persentaseKehadiran": 75
      }
    ],
    "ringkasan": {
      "totalTugas": 4,
      "hadir": 3,
      "izin": 1,
      "sakit": 0,
      "tidakHadir": 0,
      "belumDicatat": 1,
      "totalJadwal": 4,
      "persentaseKehadiran": 75,
      "kosong": false
    }
  }
}
```

Tambah `&format=csv` pada endpoint yang sama untuk menerima isi CSV
(`Content-Type: text/csv`, nama berkas `rekap_ronda_YYYY-MM.csv`);
periode tanpa data membalas `404` dan tidak ada berkas yang dibuat.

### Error

`401` dari middleware autentikasi menyertakan `code` stabil:

```json
{
  "status": "error",
  "code": "ACCESS_TOKEN_EXPIRED",
  "message": "Token akses sudah kedaluwarsa. Kirim refreshToken ke /api/auth/refresh; bila tidak tersimpan, login ulang."
}
```

Error validasi `400` dan konflik `409` berbentuk sama tanpa `code`:

```json
{ "status": "error", "message": "Warga Budi Santoso sudah bertugas pada tanggal dan shift yang sama." }
```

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

## Alur Warga

Akun warga dibuat Ketua RT (FR-AUTH-02); warga tidak melakukan registrasi
mandiri.

1. **Login** — masuk dengan akun dari Ketua RT; beranda menampilkan menu
   sesuai role Warga (FR-AUTH-01/08).
2. **Jadwal Saya** — melihat jadwal ronda yang memuat dirinya
   (FR-JDW-03).
3. **Riwayat Kehadiran** — melihat catatan kehadiran milik sendiri
   (FR-ABS-03).
4. **Tukar Giliran** — mengajukan dari jadwal miliknya: memilih calon
   pengganti dari daftar dasar warga dan mengisi alasan (FR-TKG-01);
   mengubah atau membatalkan selama status masih menunggu (FR-TKG-03/04).
   Pengajuan yang ditujukan kepadanya diputuskan lewat
   `PUT /tukar-giliran/:id/keputusan`; bila disetujui, penugasan berpindah
   otomatis (FR-TKG-05/06).
5. **Catatan Kejadian** — membuat catatan saat ronda; foto dipilih di
   aplikasi dan disimpan lokal (server hanya menyimpan nama berkas);
   mengubah/menghapus hanya catatan milik sendiri, semua catatan warga
   dapat dipantau (FR-CKJ-01…10).
6. **Profil & Logout** — profil dari data akun; logout mencabut sesi di
   server (FR-AUTH-06).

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
| Daftar warga untuk pemilih pengganti | Warga membaca daftar dasar (`id`, `nama`, `username`) lewat `GET /warga`; pengelolaan data tetap Ketua RT | FR-TKG-01, FR-WRG-06 |
| Hapus warga | Ditolak bila punya jadwal mendatang; bila punya riwayat, akun dinonaktifkan (`aktif=0`) | FR-WRG-04, SRS 3.2.2 langkah 8 |
| Status kehadiran | `hadir`, `izin`, `sakit`, `tidak_hadir` | SRS tidak merinci nilai enum |
| Foto & CSV | Hanya nama berkas/isi CSV yang melintasi API; berkas fisik di storage lokal perangkat | FR-CKJ-07, FR-REK-03 |

## Pengujian

API diverifikasi selama pengembangan dengan koleksi Thunder Client
(72 request dalam 9 folder) dan skrip uji end-to-end (66 skenario) —
semua lulus, termasuk kasus negatif validasi (400/403/404/409) dan
rotasi token. Berkas uji tidak disimpan di repo final; bila diperlukan
kembali, koleksi dan skripnya masih ada di riwayat git (commit `cc694d5`).
