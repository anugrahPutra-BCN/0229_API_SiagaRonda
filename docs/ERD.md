# ERD & Desain Database — SiagaRonda API

Dokumen ini menjadi acuan implementasi database MySQL 8 untuk backend SiagaRonda.
Skema aktual ada di [`db/schema.sql`](../db/schema.sql), data awal di
[`db/seed.js`](../db/seed.js).

## 1. Entity Relationship Diagram

Jumlah tabel **lima**, sesuai lima entitas utama pada SRS B.4.1.

```mermaid
erDiagram
    users ||--o{ jadwal_ronda : "membuat"
    users ||--o{ kehadiran : "dicatat untuk"
    jadwal_ronda ||--o{ kehadiran : "memiliki"
    users ||--o{ tukar_giliran : "mengajukan"
    users ||--o{ tukar_giliran : "menjadi pengganti"
    jadwal_ronda ||--o{ tukar_giliran : "dipertukarkan"
    users ||--o{ catatan_kejadian : "membuat"

    users {
        BIGINT id PK
        VARCHAR nama
        VARCHAR username UK
        VARCHAR password_hash
        VARCHAR no_hp
        VARCHAR alamat
        ENUM role
        TINYINT is_active
        DATETIME deleted_at
        CHAR refresh_token_hash
        DATETIME refresh_token_expires_at
        INT session_version
        DATETIME created_at
        DATETIME updated_at
    }

    jadwal_ronda {
        BIGINT id PK
        DATE tanggal
        ENUM shift
        VARCHAR pos
        JSON peserta_ids
        ENUM status
        BIGINT created_by FK
        DATETIME created_at
        DATETIME updated_at
    }

    kehadiran {
        BIGINT id PK
        BIGINT jadwal_id FK
        BIGINT user_id FK
        ENUM status
        VARCHAR catatan
        BIGINT dicatat_oleh FK
        DATETIME created_at
        DATETIME updated_at
    }

    tukar_giliran {
        BIGINT id PK
        BIGINT jadwal_id FK
        BIGINT pengaju_id FK
        BIGINT pengganti_id FK
        TEXT alasan
        ENUM status
        BIGINT diputuskan_oleh FK
        DATETIME diputuskan_at
        DATETIME created_at
        DATETIME updated_at
    }

    catatan_kejadian {
        BIGINT id PK
        BIGINT user_id FK
        VARCHAR judul
        TEXT deskripsi
        DATETIME waktu_kejadian
        VARCHAR foto_nama
        DATETIME created_at
        DATETIME updated_at
    }
```

> Relasi jadwal–warga bersifat banyak-ke-banyak, tetapi **tidak** dibuat sebagai
> tabel tersendiri agar jumlah tabel tetap lima. Daftar peserta disimpan pada
> kolom JSON `jadwal_ronda.peserta_ids` (lihat bagian 3).

## 2. Data Dictionary

### 2.1 `users`

Menyimpan akun Ketua RT dan Warga. Akun Warga dibuat oleh Ketua RT melalui
Manajemen Data Warga (FR-WRG-01); akun Ketua RT dibuat lewat seed (FR-AUTH-02).

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | Tidak | PK, auto increment |
| `nama` | VARCHAR(100) | Tidak | Nama lengkap |
| `username` | VARCHAR(50) | Tidak | Unik, dipakai login |
| `password_hash` | VARCHAR(255) | Tidak | Hash bcrypt |
| `no_hp` | VARCHAR(20) | Tidak | Nomor HP |
| `alamat` | VARCHAR(255) | Tidak | Alamat/blok |
| `role` | ENUM(`ketua_rt`, `warga`) | Tidak | Hak akses |
| `is_active` | TINYINT(1) | Tidak | 0 = dinonaktifkan |
| `deleted_at` | DATETIME | Ya | Penanda soft delete |
| `refresh_token_hash` | CHAR(64) | Ya | SHA-256 refresh token sesi aktif |
| `refresh_token_expires_at` | DATETIME | Ya | Kedaluwarsa refresh token |
| `session_version` | INT UNSIGNED | Tidak | Versi sesi; token dengan versi lama ditolak |
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

Indeks: `uq_users_username`, `uq_users_refresh_hash`, `idx_users_role`,
`idx_users_active`.

> `refresh_token_hash` dan `refresh_token_expires_at` adalah kolom teknis untuk
> memenuhi FR-AUTH-05/06 (rotasi dan pencabutan token saat logout) tanpa tabel
> tambahan. `session_version` dinaikkan pada login, refresh, logout, ganti
> password, dan penonaktifan akun, lalu dibandingkan dengan klaim `ver` pada
> access token. Dengan begitu access token dari sesi lama langsung ditolak
> walaupun masa 15 menitnya belum habis (SEC-07).

### 2.2 `jadwal_ronda`

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | Tidak | PK |
| `tanggal` | DATE | Tidak | Tidak boleh sebelum hari ini (validasi aplikasi) |
| `shift` | ENUM(`shift_1`, `shift_2`) | Tidak | Shift 1 = 21.00–24.00; Shift 2 = 00.00–03.00 |
| `pos` | VARCHAR(100) | Tidak | Nama/lokasi pos ronda |
| `peserta_ids` | JSON | Tidak | Array ID warga yang bertugas, mis. `[2, 4]` |
| `status` | ENUM(`terjadwal`, `selesai`, `dibatalkan`) | Tidak | Default `terjadwal` |
| `created_by` | BIGINT UNSIGNED | Tidak | FK `users.id` (Ketua RT) |
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

Satu tanggal + shift boleh memiliki beberapa jadwal untuk pos berbeda. Karena
peserta disimpan pada kolom JSON, anti-bentrok peserta divalidasi di service
layer (FR-JDW-08), bukan lewat constraint database.

### 2.3 `kehadiran`

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | Tidak | PK |
| `jadwal_id` | BIGINT UNSIGNED | Tidak | FK `jadwal_ronda.id`, cascade |
| `user_id` | BIGINT UNSIGNED | Tidak | FK `users.id` |
| `status` | ENUM(`hadir`, `izin`, `sakit`, `tidak_hadir`) | Tidak | Status kehadiran |
| `catatan` | VARCHAR(255) | Ya | Keterangan tambahan |
| `dicatat_oleh` | BIGINT UNSIGNED | Tidak | FK `users.id` (Ketua RT) |
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

Constraint: `UNIQUE (jadwal_id, user_id)` — satu baris per warga per jadwal.

> Nilai status tidak dirinci eksplisit di SRS; empat nilai di atas dipakai agar
> rekap dan persentase kehadiran dapat dihitung.

### 2.4 `tukar_giliran`

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | Tidak | PK |
| `jadwal_id` | BIGINT UNSIGNED | Tidak | FK `jadwal_ronda.id`, cascade |
| `pengaju_id` | BIGINT UNSIGNED | Tidak | FK `users.id` (pemilik jadwal) |
| `pengganti_id` | BIGINT UNSIGNED | Tidak | FK `users.id` (calon pengganti) |
| `alasan` | TEXT | Tidak | Alasan pertukaran |
| `status` | ENUM(`menunggu`, `disetujui`, `ditolak`) | Tidak | Default `menunggu` |
| `diputuskan_oleh` | BIGINT UNSIGNED | Ya | FK `users.id` (calon pengganti) |
| `diputuskan_at` | DATETIME | Ya | Waktu keputusan |
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

> Sesuai FR-TKG-05/08, **calon pengganti** yang menyetujui/menolak; Ketua RT
> hanya melihat. Pembatalan oleh pengaju menghapus baris pengajuan (FR-TKG-04).

### 2.5 `catatan_kejadian`

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | Tidak | PK |
| `user_id` | BIGINT UNSIGNED | Tidak | FK `users.id` (pembuat) |
| `judul` | VARCHAR(150) | Tidak | Judul catatan |
| `deskripsi` | TEXT | Tidak | Isi kejadian |
| `waktu_kejadian` | DATETIME | Tidak | Waktu kejadian (WIB) |
| `foto_nama` | VARCHAR(255) | Ya | Nama berkas lokal; `NULL` jika tanpa foto |
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

> Foto **tidak** disimpan di server. Hanya nama berkas yang dicatat; berkas
> berada di storage lokal perangkat pembuat (FR-CKJ-07/10).

## 3. Catatan Desain: Peserta Jadwal pada Kolom JSON

SRS memakai istilah **peserta jadwal** dan **penugasan**, tetapi kamus data
`JADWAL_RONDA` tidak memuat kolom penghubung ke warga. Agar jumlah tabel tetap
lima, daftar peserta disimpan sebagai array ID pada `jadwal_ronda.peserta_ids`,
misalnya:

```json
[2, 4]
```

Konsekuensi dan penanganannya:

1. **Validasi di service layer.** MySQL tidak dapat menegakkan foreign key atau
   `UNIQUE` pada isi kolom JSON. Karena itu API memvalidasi bahwa setiap ID
   benar-benar warga aktif sebelum menyimpan.
2. **Anti-bentrok (FR-JDW-08).** Sebelum menyimpan, API membaca jadwal lain pada
   tanggal + shift yang sama dan memastikan tidak ada ID peserta yang sama.
3. **Tukar giliran (FR-TKG-06).** Saat pengajuan disetujui, ID pengaju diganti
   dengan ID pengganti di dalam array, lalu data `kehadiran` disesuaikan dalam
   satu transaksi.
4. **Rekap (FR-REK-*).** API memperluas array peserta menjadi baris penugasan
   sebelum menghitung rekap dan persentase.
5. **Integritas riwayat.** Warga yang memiliki riwayat dinonaktifkan, bukan
   dihapus, sehingga ID di dalam array lama tetap dapat ditampilkan.

## 4. Aturan Integritas di Service Layer

1. Tanggal jadwal ≥ hari ini (FR-JDW-01).
2. Minimal satu peserta per jadwal (FR-JDW-01).
3. Warga tidak bentrok pada tanggal + shift yang sama (FR-JDW-08).
4. Warga dengan jadwal mendatang berstatus `terjadwal` tidak boleh dihapus
   (FR-WRG-04).
5. Warga dengan riwayat dinonaktifkan (`is_active = 0`, `deleted_at` diisi),
   bukan dihapus permanen.
6. Tukar giliran hanya untuk jadwal milik pengaju, status jadwal `terjadwal`,
   tanggal belum lewat, pengganti ≠ pengaju, dan pengganti tidak bentrok
   (FR-TKG-09).
7. Persetujuan tukar mengganti ID peserta pada `jadwal_ronda.peserta_ids` dan
   menyesuaikan `kehadiran` dalam **satu transaksi** (FR-TKG-06).
8. Satu warga hanya boleh punya satu pengajuan aktif (`menunggu`) per jadwal.

## 5. Catatan Implementasi

- Semua tabel `InnoDB`, `utf8mb4`, `utf8mb4_unicode_ci`.
- Waktu disimpan sebagai `DATETIME` dan diperlakukan sebagai **WIB (UTC+7)**.
- `password_hash` memakai bcrypt cost 10.
- Refresh token disimpan sebagai hash SHA-256; token asli hanya dikirim ke klien.
- Satu akun memiliki **satu sesi aktif**. Login baru menggantikan refresh token
  lama; logout mencabut token tersebut di server (FR-AUTH-06).
