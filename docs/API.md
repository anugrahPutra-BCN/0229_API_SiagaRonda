# Kontrak REST API — SiagaRonda

Dokumen ini merangkum bentuk request dan response yang dipakai aplikasi Android.
Daftar endpoint lengkap ada di [`../README.md`](../README.md).

- **Base URL pengembangan:** `http://10.0.2.2:3000` (emulator Android) atau
  `http://<IP-komputer>:3000` (perangkat fisik).
- **Format data:** JSON kecuali ekspor CSV.
- **Autentikasi:** `Authorization: Bearer <accessToken>`.
- **Tanggal:** `YYYY-MM-DD`. **Tanggal + jam:** `YYYY-MM-DD HH:mm:ss` (WIB).
- **Zona waktu:** seluruh waktu memakai WIB (UTC+7).
- **Path:** mengikuti SRS B.5. Server melayani kedua bentuk — tanpa prefix
  (`/auth/login`, `/tukar-giliran`, dst.) persis SRS dan dengan prefix `/api`
  (`/api/auth/login`, dst.) untuk kompatibilitas klien yang sudah ada. Dokumen
  ini memakai bentuk `/api/...`; bentuk tanpa prefix berperilaku identik.
- **Sesi:** access token 15 menit, refresh token 7 hari. Setiap request
  terautentikasi juga mencocokkan versi sesi di database, sehingga token dari
  sesi yang sudah di-refresh/di-logout langsung dibalas `401`.

## Format Response

Berhasil:

```json
{ "status": "ok", "message": "opsional", "data": {} }
```

Gagal:

```json
{ "status": "error", "message": "Penjelasan kesalahan." }
```

Kode status yang dipakai: `200`, `201`, `400`, `401`, `403`, `404`, `409`,
`413`, `500`, dan `503` (health check database).

Khusus `401` dari middleware autentikasi, response menyertakan `code` yang stabil
agar klien tidak perlu mencocokkan teks pesan:

| `code` | Arti | Tindakan klien |
|---|---|---|
| `TOKEN_MISSING` | Header `Authorization` tidak ada | Kirim token; bila token kosong arahkan ke login |
| `ACCESS_TOKEN_EXPIRED` | Access token sudah lewat 15 menit | Panggil `/api/auth/refresh`, lalu ulangi request |
| `ACCESS_TOKEN_INVALID` | Tanda tangan/format token salah | Hapus token, arahkan ke login |
| `SESSION_REVOKED` | Sesi sudah di-refresh, di-logout, atau diganti | Hapus token, arahkan ke login |
| `ACCOUNT_INACTIVE` | Akun dinonaktifkan/dihapus | Hapus token, arahkan ke login |

Hanya `ACCESS_TOKEN_EXPIRED` yang boleh memicu refresh otomatis. Kode lainnya
berarti refresh token juga tidak akan berhasil, jadi pengguna harus login ulang.

Refresh token hanya dikirim sekali pada respons login/refresh. Server menyimpan
hash-nya, bukan teks asli, sehingga **tidak bisa dilihat atau diminta ulang**.
Bila klien tidak menyimpannya dan access token sudah kedaluwarsa, satu-satunya
jalan adalah login ulang. Aplikasi Android menyimpannya di DataStore, jadi hal
ini tidak terjadi pada pengguna.

---

## 1. Auth

### `POST /api/auth/login`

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

### `POST /api/auth/refresh`

Request: `{ "refreshToken": "eyJ..." }`

Response sama seperti login. Refresh token lama langsung dicabut (rotasi) dan
`session_version` akun dinaikkan, sehingga **access token lama juga langsung
ditolak** (`401`) walaupun masa 15 menitnya belum habis. Klien harus segera
memakai `accessToken` baru dari respons ini.

### `POST /api/auth/logout`

Request: `{ "refreshToken": "eyJ..." }`

Response: `{ "status": "ok", "message": "Logout berhasil." }`

Logout mencabut refresh token dan menaikkan `session_version`, sehingga access
token yang masih tersimpan di perangkat langsung tidak berlaku.

### `GET /api/auth/me`

Response `200`:

```json
{
  "status": "ok",
  "data": {
    "id": 1,
    "nama": "Ketua RT",
    "username": "ketuart",
    "no_hp": "081200000001",
    "alamat": "Sekretariat RT",
    "role": "ketua_rt"
  }
}
```

### Siklus token & refresh (FR-AUTH-05, FR-AUTH-12)

| Token | Masa berlaku | Disimpan di | Fungsi |
|---|---|---|---|
| Access token | 15 menit | DataStore | Header `Authorization: Bearer ...` |
| Refresh token | 7 hari, diperbarui setiap dipakai (*sliding*) | DataStore | Menukar pasangan token baru |

Aturan wajib di sisi aplikasi Android:

1. **Refresh proaktif.** Jika sisa umur access token < ±60 detik, panggil
   `POST /api/auth/refresh` lebih dulu.
2. **Refresh reaktif.** Bila menerima `401 ACCESS_TOKEN_EXPIRED`, refresh
   sekali lalu ulangi request itu **satu kali saja**.
3. **Single-flight.** Hanya satu proses refresh berjalan (mutex); server
   merotasi refresh token, jadi dua refresh bersamaan membuat yang kedua
   `401`.
4. **Simpan atomik.** Setelah refresh sukses, simpan `accessToken`,
   `refreshToken`, dan `expiresAt` sekaligus; access token lama langsung
   ditolak server (`SESSION_REVOKED`) karena `session_version` naik.
5. **Gagal refresh = login ulang.** Hapus token dari DataStore, arahkan ke
   halaman Login. Jangan tampilkan token di UI/log (NFR-SEC-08).

Contoh `Authenticator` OkHttp (ringkas):

```kotlin
class TokenAuthenticator(
    private val store: TokenStore,
    private val refreshApi: AuthApi, // Retrofit TANPA authenticator ini
    private val onSessionExpired: () -> Unit,
) : Authenticator {
    private val mutex = Mutex()

    override fun authenticate(route: Route?, response: Response): Request? {
        val sent = response.request.header("Authorization")?.removePrefix("Bearer ")
            ?: return null
        if (responseCount(response) >= 2) return null

        return runBlocking {
            mutex.withLock {
                val current = store.accessToken()
                if (current != null && current != sent) {
                    return@withLock response.request.newBuilder()
                        .header("Authorization", "Bearer $current").build()
                }
                val refresh = store.refreshToken() ?: return@withLock null
                val body = runCatching { refreshApi.refresh(RefreshRequest(refresh)) }
                    .getOrNull()?.takeIf { it.isSuccessful }?.body()?.data

                if (body == null) {
                    store.clear(); onSessionExpired(); return@withLock null
                }
                store.save(body.accessToken, body.refreshToken, body.expiresIn)
                response.request.newBuilder()
                    .header("Authorization", "Bearer ${body.accessToken}").build()
            }
        }
    }
}
```

**Refresh token hilang/terlupa tidak bisa dipulihkan.** Server hanya
menyimpan hash SHA-256; token asli hanya ada di DataStore perangkat. Bila
data aplikasi dihapus, aplikasi dipasang ulang, ganti perangkat, atau
refresh token lewat 7 hari, satu-satunya jalan adalah **login ulang**
dengan username + password — persis FR-AUTH-05. Di Thunder Client, login
ulang berarti menjalankan folder **01. Auth** lagi.

Beda dengan **lupa kata sandi**: warga dapat diganti kata sandinya oleh
Ketua RT lewat `PUT /api/warga/:id` (FR-WRG-03). Ketua RT lupa kata sandi
tidak diatur SRS; saat ini hanya bisa lewat `npm run db:seed -- --reset`
oleh operator server.

---

## 2. Warga

Akses seluruh endpoint: **Ketua RT**.

### `POST /api/warga`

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

Response `201`:

```json
{
  "status": "ok",
  "message": "Data warga dan akun login berhasil dibuat.",
  "data": {
    "id": 2,
    "nama": "Budi Santoso",
    "username": "warga01",
    "noHp": "081200000002",
    "alamat": "Blok A No. 1",
    "role": "warga"
  }
}
```

### `GET /api/warga`

Akses: **Ketua RT**. Semua query opsional:

| Query | Contoh | Arti |
|---|---|---|
| `search` | `budi` | Cari pada nama, username, no. HP, atau alamat |
| `includeInactive` | `1` | Ikutkan warga nonaktif (hasil soft delete); nilai `1`/`true` |
| `status` | `nonaktif` | Hanya tampilkan warga nonaktif |

Contoh lengkap: `GET /api/warga?search=budi&includeInactive=1` berarti
"cari kata **budi** pada data warga, dan sertakan juga akun yang sudah
dinonaktifkan". Tanpa `includeInactive`, hanya warga aktif yang dikembalikan.

Response `200`:

```json
{
  "status": "ok",
  "data": [
    {
      "id": 2,
      "nama": "Budi Santoso",
      "username": "warga01",
      "noHp": "081200000002",
      "alamat": "Blok A No. 1",
      "role": "warga",
      "isActive": true,
      "createdAt": "2026-12-06 14:00:00",
      "updatedAt": "2026-12-06 14:00:00"
    }
  ]
}
```

### `PUT /api/warga/:id`

Semua field opsional. Kirim `password` hanya bila ingin mengganti kata sandi;
perubahan kata sandi mencabut seluruh sesi warga tersebut.

```json
{
  "nama": "Budi Santoso Baru",
  "noHp": "081200000002",
  "alamat": "Blok A No. 1",
  "password": "SandiBaru123!"
}
```

### `DELETE /api/warga/:id`

Response `200`:

```json
{
  "status": "ok",
  "message": "Warga Budi Santoso berhasil dihapus.",
  "data": { "id": 2, "mode": "hard" }
}
```

`mode` bernilai `soft` bila warga memiliki riwayat ronda; data dinonaktifkan,
bukan dihapus permanen. Penghapusan ditolak `409` bila masih ada jadwal
mendatang berstatus `terjadwal`.

---

## 3. Jadwal Ronda

### `POST /api/jadwal` (Ketua RT)

```json
{
  "tanggal": "2026-12-10",
  "shift": "shift_1",
  "pos": "Pos Utama",
  "peserta": [2, 4]
}
```

Nilai `shift`: `shift_1` (21.00–24.00) atau `shift_2` (00.00–03.00).
`peserta` berisi ID warga, minimal satu. Di database, daftar ID ini disimpan
sebagai array JSON pada kolom `jadwal_ronda.peserta_ids` agar jumlah tabel tetap
lima; bentuk request/response API tidak berubah.

Response `201`:

```json
{
  "status": "ok",
  "message": "Jadwal ronda berhasil dibuat.",
  "data": {
    "id": 1,
    "tanggal": "2026-12-10",
    "shift": "shift_1",
    "shiftLabel": "Shift 1 (21.00–24.00)",
    "pos": "Pos Utama",
    "status": "terjadwal",
    "peserta": [
      { "userId": 2, "nama": "Budi Santoso", "username": "warga01", "noHp": "081200000002" },
      { "userId": 4, "nama": "Agus Wijaya", "username": "warga03", "noHp": "081200000004" }
    ],
    "createdAt": "2026-12-08 10:00:00",
    "updatedAt": "2026-12-08 10:00:00"
  }
}
```

### `GET /api/jadwal` (Ketua RT)

Query opsional: `tanggal`, `shift`, `status`, `search`.

### `GET /api/jadwal/saya` (semua role)

Mengembalikan jadwal tempat pengguna menjadi peserta.

### `GET /api/jadwal/:id`

Ketua RT dapat melihat semua; Warga hanya jadwal yang melibatkannya.

### `PUT /api/jadwal/:id` (Ketua RT)

Field opsional: `tanggal`, `shift`, `pos`, `status`, `peserta`.
Status: `terjadwal`, `selesai`, `dibatalkan`.

### `DELETE /api/jadwal/:id` (Ketua RT)

Menghapus jadwal beserta kehadiran dan tukar giliran terkait (cascade).

---

## 4. Kehadiran

Status yang dipakai: `hadir`, `izin`, `sakit`, `tidak_hadir`.

### `POST /api/kehadiran` (Ketua RT)

```json
{
  "jadwalId": 1,
  "userId": 2,
  "status": "hadir"
}
```

Response `201`:

```json
{
  "status": "ok",
  "message": "Kehadiran berhasil dicatat.",
  "data": { "id": 1, "jadwalId": 1, "userId": 2, "status": "hadir" }
}
```

### `GET /api/kehadiran/jadwal/:jadwalId` (Ketua RT)

Menampilkan seluruh peserta sebuah jadwal. Peserta yang belum dicatat memiliki
`status: null` dan `statusLabel: "Belum dicatat"`.

```json
{
  "status": "ok",
  "data": {
    "jadwal": { "id": 1, "tanggal": "2026-12-10", "shift": "shift_1", "pos": "Pos Utama", "status": "terjadwal" },
    "peserta": [
      {
        "userId": 2,
        "nama": "Budi Santoso",
        "username": "warga01",
        "kehadiranId": 1,
        "status": "hadir",
        "statusLabel": "Hadir",
        "waktuPencatatan": "2026-12-10 23:00:00",
        "createdAt": "2026-12-10 23:00:00",
        "updatedAt": "2026-12-10 23:00:00"
      }
    ]
  }
}
```

### `GET /api/kehadiran/saya` (Warga)

Riwayat kehadiran sendiri. Query opsional: `periode=YYYY-MM`, `status`.

### `GET /api/kehadiran` (Ketua RT)

Query opsional: `jadwalId`, `userId`, `status`, `tanggal`, `periode`, `search`.

### `PUT /api/kehadiran/:id` / `DELETE /api/kehadiran/:id` (Ketua RT)

`PUT` menerima `status` (dan selalu memperbarui `waktu_pencatatan` di database,
sesuai SRS B.4.1.3).

---

## 5. Tukar Giliran

### `GET /api/tukar-giliran`

- Ketua RT: seluruh pengajuan.
- Warga: pengajuan yang dibuat dan yang ditujukan kepadanya.
- Query: `status`, `peran` (`diajukan`/`diterima`), `jadwalId`, `periode`, `search`.

Contoh item response:

```json
{
  "id": 1,
  "jadwalId": 1,
  "pengajuId": 2,
  "penggantiId": 4,
  "alasan": "Ada acara keluarga",
  "status": "menunggu",
  "jadwal": { "id": 1, "tanggal": "2026-12-10", "shift": "shift_1", "pos": "Pos Utama", "status": "terjadwal" },
  "pengaju": { "id": 2, "nama": "Budi Santoso", "username": "warga01" },
  "pengganti": { "id": 4, "nama": "Agus Wijaya", "username": "warga03" },
  "createdAt": "2026-12-08 11:00:00",
  "updatedAt": "2026-12-08 11:00:00"
}
```

### `GET /api/tukar-giliran/kandidat/:jadwalId`

Daftar warga aktif yang tidak sedang bertugas pada tanggal + shift yang sama
dan bukan pengaju. Dipakai untuk mengisi pilihan calon pengganti.

```json
{
  "status": "ok",
  "data": {
    "jadwal": { "id": 1, "tanggal": "2026-12-10", "shift": "shift_1" },
    "kandidat": [
      { "id": 3, "nama": "Siti Aminah", "username": "warga02", "noHp": "081200000003" }
    ]
  }
}
```

### `POST /api/tukar-giliran` (Warga)

```json
{ "jadwalId": 1, "penggantiId": 3, "alasan": "Ada acara keluarga" }
```

### `PUT /api/tukar-giliran/:id` (Warga pengaju, status masih `menunggu`)

```json
{ "penggantiId": 5, "alasan": "Alasan diperbarui" }
```

### `DELETE /api/tukar-giliran/:id` (Warga pengaju, status masih `menunggu`)

Membatalkan pengajuan (baris dihapus).

### `PUT /api/tukar-giliran/:id/keputusan` (Calon pengganti)

Sesuai SRS B.5 no. 21. Body:

```json
{ "keputusan": "disetujui" }
```

- `disetujui`: dalam satu transaksi penugasan pengaju diganti pengganti,
  kehadiran disesuaikan, status pengajuan menjadi `disetujui`, dan pengajuan
  lain untuk jadwal yang sama otomatis ditolak (FR-TKG-06).
- `ditolak`: status pengajuan menjadi `ditolak`, jadwal tidak berubah.
  Body boleh disertai `{ "catatan": "Alasan penolakan" }` opsional (ditambahkan
  ke teks alasan).
- Nilai `keputusan` lain dibalas `400`. Hanya calon pengganti yang boleh
  memanggil endpoint ini (`403` untuk orang lain, termasuk Ketua RT).

> Alias kompatibilitas: `POST /api/tukar/:id/setujui` dan
> `POST /api/tukar/:id/tolak` tetap dilayani dengan perilaku yang sama.

---

## 6. Catatan Kejadian

### `POST /api/catatan` (Warga)

```json
{
  "judul": "Lampu pos mati",
  "deskripsi": "Lampu penerangan pos depan padam sejak pukul 22.00.",
  "waktuKejadian": "2026-12-10 22:30:00",
  "fotoNama": "foto_001.jpg"
}
```

`fotoNama` hanya nama berkas, bukan path. Berkas foto disimpan di penyimpanan
lokal perangkat melalui Photo Picker. Format JPG/PNG dan batas 5 MB divalidasi
di sisi Android.

Response `201`:

```json
{
  "status": "ok",
  "message": "Catatan kejadian berhasil disimpan.",
  "data": {
    "id": 1,
    "userId": 3,
    "judul": "Lampu pos mati",
    "deskripsi": "Lampu penerangan pos depan padam sejak pukul 22.00.",
    "waktuKejadian": "2026-12-10 22:30:00",
    "tanggalKejadian": "2026-12-10",
    "fotoNama": "foto_001.jpg",
    "pemilik": { "id": 3, "nama": "Siti Aminah", "username": "warga02" },
    "isMine": true,
    "createdAt": "2026-12-10 22:35:00",
    "updatedAt": "2026-12-10 22:35:00"
  }
}
```

### `GET /api/catatan`

Semua pengguna dapat melihat seluruh catatan. Query: `search`, `periode`,
`from`, `to`, `userId`, `limit` (maks 200), `offset`.

### `PUT /api/catatan/:id` / `DELETE /api/catatan/:id`

Hanya pembuat catatan (Warga pemilik).

---

## 7. Rekap & Ekspor

Akses: **Ketua RT**. `periode` berformat `YYYY-MM`; bila kosong dipakai bulan
berjalan (WIB).

### `GET /api/rekap?periode=2026-12`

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
        "belumDicatat": 0,
        "persentaseKehadiran": 75
      }
    ],
    "ringkasan": {
      "totalTugas": 4,
      "hadir": 3,
      "izin": 1,
      "sakit": 0,
      "tidakHadir": 0,
      "belumDicatat": 0,
      "totalJadwal": 2,
      "persentaseKehadiran": 75,
      "kosong": false
    }
  }
}
```

### `GET /api/rekap/detail?periode=2026-12`

Rincian setiap penugasan:

```json
{
  "status": "ok",
  "data": [
    {
      "tanggal": "2026-12-10",
      "shift": "shift_1",
      "pos": "Pos Utama",
      "jadwalStatus": "terjadwal",
      "userId": 2,
      "nama": "Budi Santoso",
      "username": "warga01",
      "statusKehadiran": "hadir"
    }
  ]
}
```

### `GET /api/rekap/export?periode=2026-12`

Response `200` dengan `Content-Type: text/csv` dan
`Content-Disposition: attachment; filename="rekap_ronda_2026-12.csv"`.

Isi CSV (UTF-8 dengan BOM):

```csv
Nama,Username,Total Tugas,Hadir,Izin,Sakit,Tidak Hadir,Belum Dicatat,Persentase Kehadiran (%)
Budi Santoso,warga01,4,3,1,0,0,0,75
TOTAL,,4,3,1,0,0,0,75
```

Aplikasi Android menyimpan isi CSV ke penyimpanan lokal perangkat. Bila periode
tidak memiliki data, API membalas `404` dengan pesan dan **tidak** membuat berkas
kosong (FR-REK-08).
