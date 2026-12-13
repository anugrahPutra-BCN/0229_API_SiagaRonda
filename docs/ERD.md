# ERD & Desain Database — SiagaRonda API

Dokumen ini menjadi acuan implementasi database MySQL 8 untuk backend SiagaRonda.
Skema aktual ada di [`db/schema.sql`](../db/schema.sql), data awal di
[`db/seed.js`](../db/seed.js).

**Nama tabel dan kolom mengikuti kamus data SRS B.4.1 persis** (`id_user`,
`alamat_blok`, `aktif`, `id_jadwal`, `status_kehadiran`, `waktu_pencatatan`,
`id_tukar`, `status_pengajuan`, `id_catatan`, `nama_file_foto`, dst.). Kolom
tambahan di luar kamus hanya yang diwajibkan FR pada bagian lain SRS; daftarnya
ada di bagian 3.

## 1. Entity Relationship Diagram

Jumlah tabel **lima**, sesuai lima entitas utama pada SRS B.4.1 / gambar ERD
SRS halaman 103.

```mermaid
erDiagram
    users ||--o{ kehadiran : "memiliki"
    jadwal_ronda ||--o{ kehadiran : "memiliki"
    users ||--o{ tukar_giliran : "mengajukan"
    users ||--o{ tukar_giliran : "menjadi pengganti"
    jadwal_ronda ||--o{ tukar_giliran : "dipertukarkan"
    users ||--o{ catatan_kejadian : "membuat"

    users {
        BIGINT id_user PK
        VARCHAR nama
        VARCHAR username UK
        VARCHAR password_hash
        VARCHAR no_hp
        VARCHAR alamat_blok
        ENUM role
        BOOLEAN aktif
        CHAR refresh_token_hash
        DATETIME refresh_token_expires_at
        INT session_version
        DATETIME created_at
        DATETIME updated_at
    }

    jadwal_ronda {
        BIGINT id_jadwal PK
        DATE tanggal
        ENUM shift
        VARCHAR pos
        JSON peserta_ids
        ENUM status
        DATETIME created_at
        DATETIME updated_at
    }

    kehadiran {
        BIGINT id_kehadiran PK
        BIGINT id_jadwal FK
        BIGINT id_user FK
        ENUM status_kehadiran
        DATETIME waktu_pencatatan
        DATETIME created_at
        DATETIME updated_at
    }

    tukar_giliran {
        BIGINT id_tukar PK
        BIGINT id_jadwal FK
        BIGINT id_pengaju FK
        BIGINT id_pengganti FK
        TEXT alasan
        ENUM status_pengajuan
        DATETIME created_at
        DATETIME updated_at
    }

    catatan_kejadian {
        BIGINT id_catatan PK
        BIGINT id_user FK
        VARCHAR judul
        TEXT deskripsi
        DATETIME waktu_kejadian
        VARCHAR nama_file_foto
        DATETIME created_at
        DATETIME updated_at
    }
```

Relasi pada gambar ERD SRS: `KEHADIRAN —Memiliki→ USERS`, `KEHADIRAN
—Memiliki→ JADWAL_RONDA`, `CATATAN_KEJADIAN —Membuat_Catatan→ USERS`,
`TUKAR_GILIRAN —Menjadikan→ JADWAL_RONDA`, `TUKAR_GILIRAN —memberikan→ USERS`
(sebagai pengganti), `TUKAR_GILIRAN —Mengajukan→ USERS` (sebagai pengaju).

## 2. Data Dictionary

### 2.1 `users` (SRS B.4.1.1)

Menyimpan akun Ketua RT dan Warga. Akun Warga dibuat oleh Ketua RT melalui
Manajemen Data Warga (FR-WRG-01); akun Ketua RT dibuat lewat seed (FR-AUTH-02).

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id_user` | BIGINT UNSIGNED | Tidak | PK, auto increment |
| `nama` | VARCHAR(100) | Tidak | Nama lengkap |
| `username` | VARCHAR(50) | Tidak | Unik, dipakai login |
| `password_hash` | VARCHAR(255) | Tidak | Hash bcrypt |
| `no_hp` | VARCHAR(20) | Tidak | Nomor HP |
| `alamat_blok` | VARCHAR(150) | Tidak | Alamat/blok tempat tinggal |
| `role` | ENUM(`ketua_rt`, `warga`) | Tidak | Hak akses |
| `aktif` | BOOLEAN | Tidak | Status akun; `0` = dinonaktifkan |
| `refresh_token_hash` | CHAR(64) | Ya | SHA-256 refresh token sesi aktif (teknis, FR-AUTH-05/06) |
| `refresh_token_expires_at` | DATETIME | Ya | Kedaluwarsa refresh token (teknis) |
| `session_version` | INT UNSIGNED | Tidak | Versi sesi; token dengan versi lama ditolak (teknis, NFR-SEC-07) |
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

Indeks: `uq_users_username`, `uq_users_refresh_hash`, `idx_users_role`,
`idx_users_aktif`.

> `refresh_token_hash`, `refresh_token_expires_at`, dan `session_version`
> adalah kolom teknis untuk memenuhi FR-AUTH-05/06 (rotasi dan pencabutan
> token saat logout) serta NFR-SEC-07 tanpa tabel tambahan. `session_version`
> dinaikkan pada login, refresh, logout, ganti password, dan penonaktifan
> akun, lalu dibandingkan dengan klaim `ver` pada access token. Dengan begitu
> access token dari sesi lama langsung ditolak walaupun masa 15 menitnya
> belum habis.
>
> Warga yang dihapus tetapi memiliki riwayat ronda **dinonaktifkan**
> (`aktif = 0`), bukan dihapus permanen — sesuai langkah 8 stimulus SRS 3.2.2
> ("Sistem menghapus atau menonaktifkan data sesuai keterkaitannya dengan
> riwayat ronda").

### 2.2 `jadwal_ronda` (SRS B.4.1.2 + FR-JDW-01)

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id_jadwal` | BIGINT UNSIGNED | Tidak | PK |
| `tanggal` | DATE | Tidak | Tidak boleh sebelum hari ini (validasi aplikasi) |
| `shift` | ENUM(`shift_1`, `shift_2`) | Tidak | Bentuk mesin dari "Shift 1" (21.00–24.00) / "Shift 2" (00.00–03.00) |
| `pos` | VARCHAR(100) | Tidak | **Tambahan FR-JDW-01**: jadwal wajib berisi pos ronda |
| `peserta_ids` | JSON | Tidak | **Tambahan FR-JDW-01/03**: array ID warga yang bertugas, mis. `[2, 4]` |
| `status` | ENUM(`terjadwal`, `selesai`, `dibatalkan`) | Tidak | Bentuk mesin dari "Terjadwal" dst.; default `terjadwal` |
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

Satu tanggal + shift boleh memiliki beberapa jadwal untuk pos berbeda. Karena
peserta disimpan pada kolom JSON, anti-bentrok peserta divalidasi di service
layer (FR-JDW-08), bukan lewat constraint database. Alasan penyimpanan JSON
ada di bagian 3.

### 2.3 `kehadiran` (SRS B.4.1.3)

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id_kehadiran` | BIGINT UNSIGNED | Tidak | PK |
| `id_jadwal` | BIGINT UNSIGNED | Tidak | FK `jadwal_ronda.id_jadwal`, cascade |
| `id_user` | BIGINT UNSIGNED | Tidak | FK `users.id_user` |
| `status_kehadiran` | ENUM(`hadir`, `izin`, `sakit`, `tidak_hadir`) | Tidak | Bentuk mesin dari "Hadir", "Izin", "Sakit", "Tidak Hadir" |
| `waktu_pencatatan` | DATETIME | Tidak | Waktu kehadiran dicatat/diubah terakhir (WIB) |
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

Constraint: `UNIQUE (id_jadwal, id_user)` — satu baris per warga per jadwal.

> Nilai `status_kehadiran` tidak dirinci eksplisit di SRS; empat nilai di
> atas dipakai agar rekap dan persentase kehadiran dapat dihitung.

### 2.4 `tukar_giliran` (SRS B.4.1.4)

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id_tukar` | BIGINT UNSIGNED | Tidak | PK |
| `id_jadwal` | BIGINT UNSIGNED | Tidak | FK `jadwal_ronda.id_jadwal`, cascade |
| `id_pengaju` | BIGINT UNSIGNED | Tidak | FK `users.id_user` (pemilik jadwal) |
| `id_pengganti` | BIGINT UNSIGNED | Tidak | FK `users.id_user` (calon pengganti) |
| `alasan` | TEXT | Tidak | Alasan pertukaran |
| `status_pengajuan` | ENUM(`menunggu`, `disetujui`, `ditolak`) | Tidak | Bentuk mesin dari "Menunggu Persetujuan", "Disetujui", "Ditolak"; default `menunggu` |
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

> Sesuai FR-TKG-05/08 dan endpoint SRS B.5 no. 21, **calon pengganti** yang
> menyetujui/menolak; Ketua RT hanya melihat. Pembatalan oleh pengaju
> menghapus baris pengajuan (FR-TKG-04).

### 2.5 `catatan_kejadian` (SRS B.4.1.5)

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id_catatan` | BIGINT UNSIGNED | Tidak | PK |
| `id_user` | BIGINT UNSIGNED | Tidak | FK `users.id_user` (pembuat) |
| `judul` | VARCHAR(150) | Tidak | Judul catatan |
| `deskripsi` | TEXT | Tidak | Isi kejadian |
| `waktu_kejadian` | DATETIME | Tidak | Waktu kejadian (WIB) |
| `nama_file_foto` | VARCHAR(255) | Ya | Nama berkas lokal; `NULL` jika tanpa foto |
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

> Foto **tidak** disimpan di server. Hanya nama berkas yang dicatat; berkas
> berada di storage lokal perangkat pembuat (FR-CKJ-07/10).

## 3. Penyesuaian terhadap Kamus Data SRS

Seluruh nama kolom SRS pada B.4.1 dipakai persis. Enam kolom tambahan berikut
berada di luar kamus, masing-masing karena diwajibkan FR pada bagian lain SRS
(kamus `JADWAL_RONDA` tidak memuat `pos` dan penugasan warga, padahal
FR-JDW-01 mewajibkannya):

| Kolom tambahan | Alasan SRS |
|---|---|
| `jadwal_ronda.pos` | FR-JDW-01: jadwal berisi tanggal, shift, **pos**, dan warga |
| `jadwal_ronda.peserta_ids` | FR-JDW-01/03 (warga bertugas / melihat jadwalnya), FR-TKG-06 (penggantian penugasan), endpoint B.5 no. 11 ("beserta warga yang ditugaskan") |
| `users.refresh_token_hash`, `users.refresh_token_expires_at` | FR-AUTH-05/06: rotasi dan pencabutan refresh token di server |
| `users.session_version` | NFR-SEC-07 + FR-AUTH-05: access token sesi lama langsung ditolak |

Nilai ENUM memakai bentuk mesin huruf kecil (`terjadwal`, `shift_1`,
`menunggu`, `hadir`, …) dari label tampilan SRS ("Terjadwal", "Shift 1",
"Menunggu Persetujuan", "Hadir", …) karena kamus hanya memberi contoh label,
bukan literal database.

### Peserta jadwal pada kolom JSON

SRS memakai istilah **peserta jadwal** dan **penugasan**, tetapi kamus data
`JADWAL_RONDA` tidak memuat kolom penghubung ke warga dan jumlah entitas
dibatasi lima (SRS 6: "Database memiliki lima entitas utama"). Agar jumlah
tabel tetap lima, daftar peserta disimpan sebagai array ID pada
`jadwal_ronda.peserta_ids`, misalnya:

```json
[2, 4]
```

Konsekuensi dan penanganannya:

1. **Validasi di service layer.** MySQL tidak dapat menegakkan foreign key
   pada isi kolom JSON. Karena itu API memvalidasi bahwa setiap ID
   benar-benar warga aktif sebelum menyimpan.
2. **Anti-bentrok (FR-JDW-08).** Sebelum menyimpan, API membaca jadwal lain
   pada tanggal + shift yang sama dan memastikan tidak ada ID peserta yang
   sama.
3. **Tukar giliran (FR-TKG-06).** Saat pengajuan disetujui, ID pengaju
   diganti dengan ID pengganti di dalam array, lalu data `kehadiran`
   disesuaikan dalam satu transaksi.
4. **Rekap (FR-REK-*).** API memperluas array peserta menjadi baris
   penugasan sebelum menghitung rekap dan persentase.
5. **Integritas riwayat.** Warga yang memiliki riwayat dinonaktifkan
   (`aktif = 0`), bukan dihapus, sehingga ID di dalam array lama tetap
   dapat ditampilkan.

Status keputusan desain ini menunggu konfirmasi asdos
(`PERTANYAAN_KONFIRMASI_ASDOS.md` butir 1).

## 4. Aturan Integritas di Service Layer

1. Tanggal jadwal ≥ hari ini (FR-JDW-01).
2. Minimal satu peserta per jadwal (FR-JDW-01).
3. Warga tidak bentrok pada tanggal + shift yang sama (FR-JDW-08).
4. Warga dengan jadwal mendatang berstatus `terjadwal` tidak boleh dihapus
   (FR-WRG-04).
5. Warga dengan riwayat dinonaktifkan (`aktif = 0`), bukan dihapus permanen
   (SRS 3.2.2 langkah 8).
6. Tukar giliran hanya untuk jadwal milik pengaju, status jadwal `terjadwal`,
   tanggal belum lewat, pengganti ≠ pengaju, dan pengganti tidak bentrok
   (FR-TKG-09).
7. Persetujuan tukar mengganti ID peserta pada `jadwal_ronda.peserta_ids`
   dan menyesuaikan `kehadiran` dalam **satu transaksi** (FR-TKG-06).
8. Satu warga hanya boleh punya satu pengajuan aktif (`menunggu`) per jadwal.

## 5. Catatan Implementasi

- Semua tabel `InnoDB`, `utf8mb4`, `utf8mb4_unicode_ci`.
- Waktu disimpan sebagai `DATETIME` dan diperlakukan sebagai **WIB (UTC+7)**.
- `password_hash` memakai bcrypt cost 10.
- Refresh token disimpan sebagai hash SHA-256; token asli hanya dikirim ke
  klien.
- Satu akun memiliki **satu sesi aktif**. Login baru menggantikan refresh
  token lama; logout mencabut token tersebut di server (FR-AUTH-06).
