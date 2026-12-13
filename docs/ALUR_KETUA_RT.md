# Alur Kerja Ketua RT — SiagaRonda

Dokumen ini menjelaskan alur Ketua RT dari login sampai logout, dipetakan ke
kebutuhan fungsional (FR) pada SRS SiagaRonda. Bagian akhir memuat daftar
perbedaan yang masih terbuka agar tidak diklaim lebih sesuai daripada
kenyataannya.

## 1. Peran dan hak akses

SRS hanya mengenal dua role aplikasi: **Ketua RT** (`ketua_rt`) dan **Warga**
(`warga`). PJ (Penanggung Jawab) **bukan** role aplikasi dan tidak punya akun;
PJ hanya melapor ke Ketua RT di luar aplikasi (SRS 3.4.1).

| Hal | Ketua RT | Warga |
|---|---|---|
| Akun | Dibuat lewat seed database, tidak bisa register (FR-AUTH-02) | Dibuat Ketua RT lewat Manajemen Data Warga (FR-AUTH-02) |
| Data warga | Kelola penuh (FR-WRG-01…06) | — |
| Jadwal ronda | Kelola penuh (FR-JDW-01/02/04/05/07) | Lihat jadwal sendiri (FR-JDW-03) |
| Kehadiran | Catat, ubah, hapus, cari (FR-ABS-01/02/04/05/06/07) | Lihat riwayat sendiri (FR-ABS-03) |
| Tukar giliran | Lihat & cari seluruh pengajuan (FR-TKG-02/07/08) | Ajukan/ubah/batalkan; calon pengganti memutuskan (FR-TKG-01…09) |
| Catatan kejadian | Lihat & cari semua catatan (FR-CKJ-02/10) | Buat/ubah/hapus catatan miliknya (FR-CKJ-01/03/04/09) |
| Rekap & ekspor | Penuh (FR-REK-01…08) | — |

Ketua RT **tidak** menyetujui tukar giliran. SRS FR-TKG-05 dan FR-TKG-08
menegaskan keputusan ada pada **calon pengganti**; Ketua RT hanya memantau.

> **SRS bertentangan sendiri di bagian ini.** Ringkasan produk (bagian 2) dan
> daftar fitur (4.1) menyebut Ketua RT dapat menyetujui/menolak, sedangkan
> langkah 7–8 pada 3.5.2 serta FR-TKG-05/08 menyebut calon pengganti.
> Implementasi mengikuti bagian 3.5.3 (calon pengganti) dan sudah ditanyakan
> ke asdos pada butir 2 `PERTANYAAN_KONFIRMASI_ASDOS.md`.

## 2. Alur sesi (token) Ketua RT

Sama seperti role lain, tanpa perlakuan khusus (FR-AUTH-01/03/04/12):

```mermaid
sequenceDiagram
    participant K as Ketua RT
    participant A as Aplikasi
    participant S as API

    K->>A: username + password
    A->>S: POST /api/auth/login
    S-->>A: accessToken (15 menit) + refreshToken (7 hari)
    A->>S: GET /api/jadwal (Bearer accessToken)
    S-->>A: 200 daftar jadwal
    Note over A,S: access token lewat 15 menit
    A->>S: GET /api/jadwal (Bearer lama)
    S-->>A: 401 ACCESS_TOKEN_EXPIRED
    A->>S: POST /api/auth/refresh { refreshToken }
    S-->>A: accessToken + refreshToken baru
    A->>S: ulangi GET /api/jadwal
    S-->>A: 200
```

Ketentuan:

- Refresh token bergulir: setiap refresh menerbitkan refresh token baru yang
  berlaku 7 hari lagi.
- Refresh/rotasi menaikkan `users.session_version`, sehingga access token lama
  langsung `401 SESSION_REVOKED` (bukan menunggu 15 menit).
- Satu akun satu sesi aktif: login baru menggantikan sesi lama. SRS tidak
  mengatur multi-perangkat; ini keputusan teknis yang lebih ketat.
- Logout mencabut refresh token di server (FR-AUTH-06).
- Akun Ketua RT tidak bisa dibuat atau dihapus lewat API; hanya lewat seed.

Pengujian di Thunder Client: login ada di folder **01. Auth** request 01
(menyimpan `tokenKetua` dan `refreshKetua`). Saat access token kedaluwarsa,
jalankan request **09. Refresh Cepat Ketua RT** tanpa perlu password.

## 3. Alur kerja per modul

### 3.1 Manajemen Data Warga (SRS 3.2, FR-WRG-01…06)

1. Ketua RT membuka menu → `GET /api/warga` (bisa `?search=`).
2. Tambah warga → `POST /api/warga` dengan nama, username unik, password ≥ 8,
   no. HP, alamat. Sistem memvalidasi lalu membuat akun Warga sekaligus.
3. Pilih warga → `GET /api/warga/:id`.
4. Ubah data → `PUT /api/warga/:id` (password opsional; bila diubah, sesi warga
   tersebut dicabut).
5. Hapus → konfirmasi di aplikasi → `DELETE /api/warga/:id`.
   Ditolak `409` bila warga masih punya jadwal mendatang berstatus `terjadwal`
   (FR-WRG-04).
6. Pencarian memakai `search` (nama, username, no. HP, alamat) sesuai
   FR-WRG-05.

### 3.2 Manajemen Jadwal Ronda (SRS 3.3, FR-JDW-01…08)

1. Buka menu → `GET /api/jadwal` (filter `tanggal`, `shift`, `status`,
   `search`).
2. Tambah → `POST /api/jadwal`:
   - tanggal tidak boleh sebelum hari ini (FR-JDW-01),
   - `shift_1` (21.00–24.00) atau `shift_2` (00.00–03.00),
   - `pos` wajib,
   - minimal satu warga aktif,
   - menolak warga yang sama pada tanggal + shift yang sama (FR-JDW-08).
3. Detail → `GET /api/jadwal/:id` (warga hanya boleh melihat jadwal yang
   memuat dirinya, FR-JDW-03).
4. Ubah → `PUT /api/jadwal/:id` (validasi bentrok diulang bila tanggal, shift,
   atau peserta berubah).
5. Hapus → `DELETE /api/jadwal/:id`; kehadiran dan tukar giliran terkait ikut
   terhapus lewat `ON DELETE CASCADE` (FR-JDW-05).

### 3.3 Manajemen Kehadiran (SRS 3.4, FR-ABS-01…07)

1. Ketua RT membuka menu → `GET /api/kehadiran` (filter tanggal/status/cari).
2. Pilih jadwal → `GET /api/kehadiran/jadwal/:jadwalId` untuk melihat warga
   yang bertugas.
3. Catat kehadiran → `POST /api/kehadiran` dengan `jadwalId`, `userId`,
   `status` (`hadir`, `izin`, `sakit`, `tidak_hadir`). Hanya peserta jadwal
   tersebut yang diterima; duplikat ditolak.
4. Ubah → `PUT /api/kehadiran/:id`, hapus → `DELETE /api/kehadiran/:id`.
5. Warga melihat riwayatnya sendiri lewat `GET /api/kehadiran/saya`
   (FR-ABS-03). PJ tidak punya akun; datanya dimasukkan Ketua RT.

### 3.4 Manajemen Tukar Giliran (SRS 3.5, FR-TKG-01…09)

1. Warga mengajukan → `POST /api/tukar-giliran` (jadwal miliknya, calon
   pengganti, alasan).
2. Ketua RT membuka menu → `GET /api/tukar-giliran` melihat **seluruh**
   pengajuan, dapat mencari dengan `search` (FR-TKG-02/07).
3. Calon pengganti (bukan Ketua RT) memutuskan →
   `PUT /api/tukar-giliran/:id/keputusan` dengan body
   `{ "keputusan": "disetujui" }` atau `{ "keputusan": "ditolak" }`
   (FR-TKG-05/08, SRS B.5 no. 21).
4. Bila disetujui, dalam satu transaksi peserta jadwal diganti dan kehadiran
   terkait disesuaikan (FR-TKG-06). Bila ditolak, jadwal tidak berubah.
5. Warga pengaju dapat mengubah atau membatalkan selama status `menunggu`
   (FR-TKG-03/04).

### 3.5 Manajemen Catatan Kejadian (SRS 3.6, FR-CKJ-01…10)

1. Warga membuat catatan → `POST /api/catatan`; foto dipilih lewat Photo Picker
   dan **disimpan di perangkat**, API hanya menerima nama berkas.
2. Ketua RT membuka menu → `GET /api/catatan` (semua catatan) dan detail
   `GET /api/catatan/:id`; pencarian dengan `search` (FR-CKJ-02/05/10).
3. Ketua RT **tidak** dapat membuat, mengubah, atau menghapus catatan; endpoint
   tulis dibatasi untuk role Warga dan pemilik catatan (FR-CKJ-09).

### 3.6 Rekap dan Ekspor Kehadiran (SRS 3.7, FR-REK-01…08)

1. Buka menu → `GET /api/rekap?periode=YYYY-MM` (ringkasan per warga).
2. Rincian per penugasan → `GET /api/rekap/detail?periode=YYYY-MM`.
3. Ekspor → `GET /api/rekap/export?periode=YYYY-MM`; API mengembalikan isi CSV
   (`rekap_ronda_YYYY-MM.csv`), aplikasi menyimpannya ke penyimpanan lokal
   (FR-REK-03).
4. Aplikasi menampilkan daftar berkas lokal, membuka isinya, dan menghapusnya
   setelah konfirmasi (FR-REK-04/05/07).
5. Periode tanpa data → `404` dan aplikasi tidak membuat berkas kosong
   (FR-REK-08).

### 3.7 Logout (FR-AUTH-06)

`POST /api/auth/logout` dengan refresh token: server mencabut token,
menaikkan `session_version`, aplikasi menghapus token dari DataStore.

## 4. Bagian yang menjadi tugas aplikasi Android

Backend tidak mengerjakan bagian berikut karena SRS menempatkannya di aplikasi:

| FR | Tugas aplikasi |
|---|---|
| AUTH-05 | Refresh otomatis + single-flight (lihat `ALUR_TOKEN.md`) |
| AUTH-08 | Menu dan halaman berbeda untuk Ketua RT dan Warga |
| CKJ-06/07 | Photo Picker JPG/PNG ≤ 5 MB, simpan foto di penyimpanan lokal |
| REK-03/04/05/07 | Simpan, daftar, baca, dan hapus berkas CSV di perangkat |
| REK-08 | Tampilkan pesan tanpa membuat berkas saat periode kosong |

## 5. Pemetaan 28 endpoint SRS B.5

| SRS B.5 | Implementasi | Status |
|---|---|---|
| `POST /auth/login`, `/auth/refresh`, `/auth/logout` | `/api/auth/...` dan `/auth/...` | ✅ (keduanya dilayani) |
| `GET/POST/PUT/DELETE /warga` | `/api/warga` dan `/warga` | ✅ |
| `GET/POST/PUT/DELETE /jadwal` | `/api/jadwal` dan `/jadwal` | ✅ |
| `GET/POST/PUT/DELETE /kehadiran` | `/api/kehadiran` dan `/kehadiran` | ✅ |
| `GET/POST/PUT/DELETE /tukar-giliran` | `/api/tukar-giliran` dan `/tukar-giliran` | ✅ |
| `PUT /tukar-giliran/:id/keputusan` | `PUT /api/tukar-giliran/:id/keputusan` body `{keputusan}` | ✅ (`POST /tukar/:id/setujui|tolak` tetap ada sebagai alias) |
| `GET/POST/PUT/DELETE /catatan` | `/api/catatan` dan `/catatan` | ✅ |
| `GET /rekap?periode=YYYY-MM` | `/api/rekap?periode=YYYY-MM` dan `/rekap` | ✅ |

Endpoint tambahan (tidak menggantikan yang di atas, dibutuhkan FR):
`GET /api/auth/me`, `GET /api/jadwal/saya`, `GET /api/kehadiran/saya`,
`GET /api/kehadiran/jadwal/:jadwalId`, `GET /api/kehadiran/:id`,
`GET /api/tukar-giliran/kandidat/:jadwalId`, `GET /api/tukar-giliran/:id`,
`GET /api/rekap/detail`, `GET /api/rekap/export`.

## 6. Keputusan dan perbedaan yang terbuka

| Hal | SRS | Implementasi | Status |
|---|---|---|---|
| Peserta jadwal | 5 tabel tanpa tabel penghubung jadwal–warga | Array ID pada `jadwal_ronda.peserta_ids` | Keputusan, ditanyakan ke asdos |
| Versi sesi | Tidak disebut | Kolom `users.session_version` | Tambahan untuk SEC-07 / FR-AUTH-05, tetap 5 tabel |
| Hapus warga | Hapus setelah konfirmasi; tolak bila terjadwal | Ditolak `409` bila terjadwal; jika punya riwayat → nonaktif (`aktif=0`), sesuai langkah 8 SRS 3.2.2 | Sesuai SRS |
| Status kehadiran | Tidak dirinci | `hadir`, `izin`, `sakit`, `tidak_hadir` | Keputusan |
| Nama kolom | Kamus B.4.1: `id_user`, `alamat_blok`, `aktif`, `id_jadwal`, `status_kehadiran`, `nama_file_foto`, dst. | Persis kamus B.4.1 | ✅ Sesuai SRS |
| Kolom `pos` jadwal | Tidak ada di kamus, wajib di FR-JDW-01 | `jadwal_ronda.pos` | Mengikuti FR-JDW-01 |
| Sesi per akun | Tidak diatur | Satu sesi aktif | Keputusan teknis, tidak bertentangan |
| Otoritas tukar giliran | 3.5.3 + B.5 no. 21: calon pengganti; bagian 2 dan 4.1: Ketua RT | Calon pengganti | Mengikuti 3.5.3/B.5; pertanyaan asdos butir 2 |

Daftar pertanyaan lengkap ada di `PERTANYAAN_KONFIRMASI_ASDOS.md`.

## 7. Urutan uji Ketua RT di Thunder Client

1. `01. Auth` request **01** (login Ketua RT) → mengisi `tokenKetua`,
   `refreshKetua`, tanggal uji, dan username uji.
2. `02. Warga` → CRUD warga.
3. `03. Jadwal Ronda` → buat/ubah/hapus jadwal.
4. `04. Kehadiran` → catat dan ubah kehadiran.
5. `05. Tukar Giliran` → Ketua RT melihat semua; persetujuan diuji sebagai
   calon pengganti.
6. `06. Catatan Kejadian` → Ketua RT melihat semua catatan.
7. `07. Rekap & Ekspor` → ringkasan, detail, CSV, periode kosong.
8. `08. Aturan Hapus` → soft/hard delete, cascade, guard jadwal.
9. `09. Lain-lain` → 404, logout, token setelah logout.

Bila access token kedaluwarsa di tengah jalan, jalankan `01. Auth` request
**09** lalu ulangi langkah terakhir.
