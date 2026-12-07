# ERD & Desain Database — SiagaRonda API

Dokumen ini menjadi acuan implementasi database MySQL 8 untuk backend SiagaRonda.
Skema aktual ada di [`db/schema.sql`](../db/schema.sql), data awal di
[`db/seed.js`](../db/seed.js).

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o{ jadwal_ronda : "membuat"
    users ||--o{ jadwal_peserta : "bertugas"
    jadwal_ronda ||--|{ jadwal_peserta : "berisi"
    users ||--o{ kehadiran : "dicatat untuk"
    jadwal_ronda ||--o{ kehadiran : "memiliki"
    users ||--o{ tukar_giliran : "mengajukan"
    users ||--o{ tukar_giliran : "menjadi pengganti"
    jadwal_ronda ||--o{ tukar_giliran : "dipertukarkan"
    users ||--o{ catatan_kejadian : "membuat"
    users ||--o{ refresh_tokens : "memiliki"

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
        DATETIME created_at
        DATETIME updated_at
    }

    jadwal_ronda {
        BIGINT id PK
        DATE tanggal
        ENUM shift
        VARCHAR pos
        ENUM status
        BIGINT created_by FK
        DATETIME created_at
        DATETIME updated_at
    }

    jadwal_peserta {
        BIGINT id PK
        BIGINT jadwal_id FK
        BIGINT user_id FK
        DATE tanggal
        ENUM shift
        DATETIME created_at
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

    refresh_tokens {
        BIGINT id PK
        BIGINT user_id FK
        CHAR token_hash UK
        DATETIME expires_at
        DATETIME revoked_at
        DATETIME created_at
    }
```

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
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

Indeks: `uq_users_username`, `idx_users_role`, `idx_users_active`.

### 2.2 `jadwal_ronda`

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | Tidak | PK |
| `tanggal` | DATE | Tidak | Tidak boleh sebelum hari ini (validasi aplikasi) |
| `shift` | ENUM(`shift_1`, `shift_2`) | Tidak | Shift 1 = 21.00–24.00; Shift 2 = 00.00–03.00 |
| `pos` | VARCHAR(100) | Tidak | Nama/lokasi pos ronda |
| `status` | ENUM(`terjadwal`, `selesai`, `dibatalkan`) | Tidak | Default `terjadwal` |
| `created_by` | BIGINT UNSIGNED | Tidak | FK `users.id` (Ketua RT) |
| `created_at`, `updated_at` | DATETIME | Tidak | Audit waktu |

### 2.3 `jadwal_peserta`

Penghubung banyak-ke-banyak jadwal ↔ warga. Satu jadwal minimal satu peserta.

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | Tidak | PK |
| `jadwal_id` | BIGINT UNSIGNED | Tidak | FK `jadwal_ronda.id`, cascade |
| `user_id` | BIGINT UNSIGNED | Tidak | FK `users.id` |
| `tanggal` | DATE | Tidak | Salinan tanggal jadwal |
| `shift` | ENUM(`shift_1`, `shift_2`) | Tidak | Salinan shift jadwal |
| `created_at` | DATETIME | Tidak | Audit waktu |

Constraint:
- `UNIQUE (jadwal_id, user_id)` — tidak dobel dalam satu jadwal.
- `UNIQUE (user_id, tanggal, shift)` — **mencegah bentrok** warga pada tanggal +
  shift yang sama di jadwal berbeda (FR-JDW-08).

> Service wajib menyinkronkan `tanggal` dan `shift` saat jadwal dibuat/diubah.

### 2.4 `kehadiran`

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

### 2.5 `tukar_giliran`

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

### 2.6 `catatan_kejadian`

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

### 2.7 `refresh_tokens`

Mendukung logout yang mencabut refresh token di server (FR-AUTH-06).

| Kolom | Tipe | Null | Keterangan |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | Tidak | PK |
| `user_id` | BIGINT UNSIGNED | Tidak | FK `users.id`, cascade |
| `token_hash` | CHAR(64) | Tidak | SHA-256 dari refresh token |
| `expires_at` | DATETIME | Tidak | 7 hari sejak diterbitkan |
| `revoked_at` | DATETIME | Ya | Diisi saat logout/rotasi |
| `created_at` | DATETIME | Tidak | Audit waktu |

## 3. Tabel Pendukung di Luar Lima Entitas SRS

SRS bagian B.4.1 menyebut lima entitas utama: `USERS`, `JADWAL_RONDA`,
`KEHADIRAN`, `TUKAR_GILIRAN`, dan `CATATAN_KEJADIAN`. Kelima entitas itu tetap
dipakai apa adanya; tidak ada entitas bisnis yang ditambah atau dihilangkan.
Dua tabel berikut hanya **tabel pendukung** (bukan entitas bisnis baru) agar
FR di SRS dapat dijalankan:

1. **`jadwal_peserta`** — kamus data `JADWAL_RONDA` di SRS tidak memuat kolom
   penghubung ke warga dan juga tidak memuat `pos`, padahal FR-JDW-01
   mewajibkan jadwal berisi tanggal, shift, **pos**, dan **minimal satu warga
   yang bertugas**. FR-JDW-03 (warga melihat jadwalnya), FR-JDW-06 (cari
   berdasarkan informasi warga), FR-JDW-08 (anti-bentrok), dan FR-TKG-06
   ("memperbarui peserta jadwal") juga membutuhkan relasi jadwal–warga.
   Karena satu jadwal dapat berisi beberapa warga dan satu warga dapat bertugas
   di banyak jadwal, relasinya banyak-ke-banyak sehingga perlu tabel penghubung.
   Kolom salinan `tanggal` dan `shift` dipakai agar constraint
   `UNIQUE (user_id, tanggal, shift)` dapat menegakkan anti-bentrok di level
   database.

2. **`refresh_tokens`** — FR-AUTH-05/06 mewajibkan refresh token dapat
   diperbarui dan **dicabut di server saat logout**, sedangkan JWT bersifat
   stateless. Server perlu menyimpan daftar token (dalam bentuk hash SHA-256)
   untuk dapat mencabutnya. Tabel ini adalah sarana teknis autentikasi, bukan
   data bisnis, sehingga tidak dicantumkan pada kamus data SRS.

Dengan demikian, bila pembimbing menghitung "lima entitas utama", jumlahnya
tetap lima; `jadwal_peserta` dan `refresh_tokens` adalah implementasi teknis
yang mendukung FR, dan sengaja diberi komentar "pendukung" pada `schema.sql`.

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
7. Persetujuan tukar mengganti `jadwal_peserta` dan menyesuaikan `kehadiran`
   dalam **satu transaksi** (FR-TKG-06).
8. Satu warga hanya boleh punya satu pengajuan aktif (`menunggu`) per jadwal.

## 5. Catatan Implementasi

- Semua tabel `InnoDB`, `utf8mb4`, `utf8mb4_unicode_ci`.
- Waktu disimpan sebagai `DATETIME` dan diperlakukan sebagai **WIB (UTC+7)**.
- `password_hash` memakai bcrypt cost 10.
- Refresh token disimpan sebagai hash SHA-256; token asli hanya dikirim ke klien.
