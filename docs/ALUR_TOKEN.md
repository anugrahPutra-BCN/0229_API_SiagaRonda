# Alur Access Token & Refresh Token — SiagaRonda

Dokumen ini menjelaskan cara aplikasi Android menjaga sesi login agar pengguna
**tidak perlu login ulang setiap 15 menit**.

## 1. Angka yang dipakai

| Token | Masa berlaku | Disimpan di | Fungsi |
|---|---|---|---|
| Access token | 15 menit (FR-AUTH-12) | memori + DataStore | header `Authorization: Bearer ...` |
| Refresh token | 7 hari, **diperbarui setiap refresh** | DataStore | menukar access token baru |

Refresh token memakai masa berlaku bergulir (*sliding*): setiap kali dipakai,
server menerbitkan refresh token baru yang berlaku 7 hari lagi. Selama
pengguna membuka aplikasi minimal sekali dalam 7 hari, sesi tidak pernah habis.

## 2. Alur normal

```mermaid
sequenceDiagram
    participant U as Pengguna
    participant A as Aplikasi Android
    participant S as API SiagaRonda

    U->>A: buka aplikasi
    A->>A: baca accessToken + expiresAt dari DataStore
    alt access token masih berlaku (> 1 menit)
        A->>S: GET /api/jadwal/saya (Bearer accessToken)
        S-->>A: 200 data
    else hampir/sudah kedaluwarsa
        A->>S: POST /api/auth/refresh { refreshToken }
        S-->>A: 200 accessToken baru + refreshToken baru
        A->>A: simpan kedua token baru
        A->>S: ulangi request dengan accessToken baru
        S-->>A: 200 data
    end
    A-->>U: halaman tampil tanpa diminta login
```

## 3. Aturan wajib di sisi aplikasi

1. **Refresh proaktif.** Sebelum mengirim request, jika sisa umur access token
   kurang dari ±60 detik, panggil `POST /api/auth/refresh` lebih dulu.
2. **Refresh reaktif.** Bila tetap menerima `401` dengan pesan sesi berakhir,
   refresh sekali lalu ulangi request tersebut **satu kali saja**.
3. **Single-flight.** Hanya boleh ada **satu** proses refresh berjalan. Request
   lain menunggu hasilnya (mutex), lalu memakai token baru. Ini penting karena
   server merotasi refresh token: dua refresh bersamaan membuat yang kedua
   `401`.
4. **Ganti token secara atomik.** Setelah refresh sukses, simpan `accessToken`,
   `refreshToken`, dan `expiresAt` sekaligus. Jangan pernah memakai access token
   lama setelah itu — server sudah menolaknya lewat `session_version`.
5. **Gagal refresh = login ulang.** Bila refresh dibalas `401` (kedaluwarsa,
   sudah di-logout, sandi diganti, akun dinonaktifkan), hapus token dari
   DataStore lalu arahkan ke halaman Login.
6. **Jangan tampilkan token** di UI maupun log (SEC-08).

## 4. Kapan pengguna memang harus login ulang

- Tidak membuka aplikasi lebih dari 7 hari.
- Menekan tombol **Logout** (refresh token dicabut di server).
- Kata sandi diubah oleh Ketua RT.
- Akun dinonaktifkan/dihapus.
- Login di perangkat lain (satu akun satu sesi aktif).

## 5. Contoh implementasi Kotlin (OkHttp)

`TokenStore` membungkus DataStore:

```kotlin
class TokenStore(private val context: Context) {
    // key: access_token, refresh_token, access_expires_at (epoch millis)
}
```

`Authenticator` menangani `401` dengan single-flight:

```kotlin
class TokenAuthenticator(
    private val store: TokenStore,
    private val refreshApi: AuthApi,      // Retrofit TANPA authenticator ini
    private val onSessionExpired: () -> Unit,
) : Authenticator {

    private val mutex = Mutex()

    override fun authenticate(route: Route?, response: Response): Request? {
        val sent = response.request.header("Authorization")?.removePrefix("Bearer ")
            ?: return null
        if (responseCount(response) >= 2) return null   // sudah dicoba sekali

        return runBlocking {
            mutex.withLock {
                val current = store.accessToken()
                // Request lain sudah memperbarui token: cukup pakai token baru.
                if (current != null && current != sent) {
                    return@withLock response.request.newBuilder()
                        .header("Authorization", "Bearer $current")
                        .build()
                }

                val refresh = store.refreshToken() ?: return@withLock null
                val body = runCatching { refreshApi.refresh(RefreshRequest(refresh)) }
                    .getOrNull()
                    ?.takeIf { it.isSuccessful }
                    ?.body()
                    ?.data

                if (body == null) {
                    store.clear()
                    onSessionExpired()
                    return@withLock null
                }

                store.save(body.accessToken, body.refreshToken, body.expiresIn)
                response.request.newBuilder()
                    .header("Authorization", "Bearer ${body.accessToken}")
                    .build()
            }
        }
    }

    private fun responseCount(response: Response): Int {
        var count = 1
        var prior = response.priorResponse
        while (prior != null) {
            count++
            prior = prior.priorResponse
        }
        return count
    }
}
```

Catatan:

- `refreshApi` harus memakai `OkHttpClient` **tanpa** `TokenAuthenticator` ini,
  agar tidak terjadi rekursi saat memanggil `/api/auth/refresh`.
- `runBlocking` aman di sini karena `Authenticator` berjalan di thread jaringan,
  bukan main thread.
- Interceptor proaktif cukup memeriksa `expiresAt` dan memanggil fungsi refresh
  yang sama di bawah mutex.

## 6. Kontrak backend yang dipakai

```http
POST /api/auth/refresh
Content-Type: application/json

{ "refreshToken": "eyJ..." }
```

Response `200` sama seperti login:

```json
{
  "status": "ok",
  "data": {
    "tokenType": "Bearer",
    "accessToken": "eyJ...",
    "refreshToken": "eyJ...",
    "expiresIn": 900,
    "refreshExpiresIn": 604800,
    "user": { "id": 2, "nama": "Budi Santoso", "role": "warga" }
  }
}
```

Refresh token lama langsung `401`, dan access token lama juga langsung `401`
karena `users.session_version` dinaikkan.

Untuk pengujian manual di Thunder Client/Postman, urutan ini sudah ada di
folder **01. Auth** koleksi `tests/SiagaRonda.postman_collection.json`.

## 7. Kalau di Thunder Client muncul "Token akses sudah kedaluwarsa"

Pesan itu **bukan bug**. Server hanya menerbitkan token saat diminta; yang
menyegarkan otomatis adalah kode aplikasi, bukan alat uji. Thunder Client dan
Postman mengirim request apa adanya, jadi setelah 15 menit token pasti ditolak.

Yang dilakukan saat menguji:

1. Jalankan refresh cepat untuk akun terkait di folder **01. Auth**:
   nomor **09** (Ketua RT), **10** (`warga01`), **11** (`warga02`), atau
   **06** (`warga03`). Request ini hanya mengirim refresh token, tanpa password.
2. Bila ingin dari awal, jalankan ulang folder **01. Auth** (klik kanan →
   **Run Folder**) — 11 request, selesai dalam hitungan detik.

Refresh token disimpan otomatis oleh skrip login ke environment
(`refreshKetua`, `refreshWarga1`, `refreshWarga2`, `refreshWarga3`), jadi tidak
perlu mencatatnya manual. Jika environment dihapus atau refresh token sudah
kedaluwarsa (7 hari), login ulang adalah satu-satunya cara: server hanya
menyimpan hash-nya sehingga token asli tidak bisa ditampilkan lagi.

Bedakan penyebabnya lewat `code` pada response `401`:

| `code` | Arti | Tindakan |
|---|---|---|
| `ACCESS_TOKEN_EXPIRED` | Umur token lewat 15 menit | Refresh, lalu ulangi request |
| `SESSION_REVOKED` | Sesi sudah di-refresh/di-logout | Login ulang / jalankan folder 01 |
| `ACCESS_TOKEN_INVALID` | Token rusak atau salah secret | Login ulang |
| `ACCOUNT_INACTIVE` | Akun dinonaktifkan | Hubungi Ketua RT |

Di aplikasi Android, ketiga kode selain `ACCESS_TOKEN_EXPIRED` langsung
mengakhiri sesi dan membuka halaman Login; `ACCESS_TOKEN_EXPIRED` ditangani
diam-diam oleh `TokenAuthenticator` sehingga pengguna tidak melihat apa pun.

## 8. Refresh token hilang, terlupa, atau terhapus

Refresh token **tidak bisa dipulihkan**. Server hanya menyimpan hash SHA-256
di `users.refresh_token_hash`; token asli hanya ada di perangkat pengguna
(DataStore). Bila token asli hilang, tidak ada endpoint "lupa token" dan
memang tidak boleh ada — siapa pun yang bisa meminta token pengganti tanpa
password berarti bisa mengambil alih akun.

| Kondisi | Akibat | Jalan keluar |
|---|---|---|
| Data aplikasi dihapus / clear DataStore | Refresh token hilang | Login ulang dengan username + password |
| Aplikasi dihapus lalu dipasang lagi | Refresh token hilang | Login ulang |
| Ganti HP / pindah perangkat | Refresh token tidak ikut | Login ulang di perangkat baru (sesi lama otomatis tergantikan) |
| Environment Thunder Client direset/dihapus | `refreshKetua` dsb. kosong | Jalankan folder **01. Auth** lagi (login) |
| Refresh token lewat 7 hari | `POST /api/auth/refresh` → `401` | Login ulang |
| Klien salah menyimpan (mis. hanya menyimpan access token) | Access token habis → `401`, refresh mustahil | Login ulang; perbaiki penyimpanan token di klien |

Perilaku ini sesuai SRS: FR-AUTH-05 mewajibkan "Jika refresh gagal, aplikasi
harus mengarahkan pengguna ke halaman login". Login ulang **bukan** hal
darurat: pengguna cukup memasukkan username + password seperti pertama kali,
lalu aplikasi menyimpan pasangan token yang baru.

Di Thunder Client, cara login ulang tanpa menghapus data uji:

1. Folder **01. Auth**, request **01** (Ketua RT) / login warga terkait —
   request ini menyimpan token baru ke environment.
2. Request lama yang memakai token sebelumnya akan `401 SESSION_REVOKED`
   (normal, satu sesi aktif) — pakai token dari environment yang baru.

Bedakan dengan **lupa kata sandi** (masalah lain):

- **Warga lupa kata sandi:** Ketua RT menggantinya lewat
  `PUT /api/warga/:id` dengan field `password` baru (FR-WRG-03). Sesi lama
  warga tersebut langsung dicabut; warga login dengan kata sandi baru.
- **Ketua RT lupa kata sandi:** SRS tidak menyediakan mekanisme reset.
  Satu-satunya jalan teknis saat ini adalah menjalankan seed dengan reset
  (`npm run db:seed -- --reset`) di server — tindakan operator server,
  bukan fitur aplikasi. Celah SRS ini dicatat di
  `PERTANYAAN_KONFIRMASI_ASDOS.md`.
