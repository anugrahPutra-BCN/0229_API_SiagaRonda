# Panduan Pengujian API — Thunder Client / Postman

Folder ini menyediakan dua bentuk data uji:

| Berkas | Isi |
|---|---|
| `SiagaRonda.postman_collection.json` | **72 request** siap klik, terbagi 9 folder, sudah otomatis menyimpan token dan ID |
| `SiagaRonda.postman_environment.json` | Variabel lingkungan (`baseUrl`, token, ID, tanggal uji) |
| `build-collection.js` | Generator koleksi + environment (jalankan `node tests/build-collection.js` bila kontrak berubah) |
| `e2e.ps1` | Skrip uji otomatis 66 skenario (pembanding) |

Koleksi memakai format **Postman Collection v2.1**, sehingga dapat diimpor ke
**Postman** maupun **Thunder Client**. Saat diimpor ke Thunder Client, skrip
`pm.*` otomatis diterjemahkan menjadi `tc.*` oleh ekstensi.

---

## 1. Persiapan

1. Aktifkan MySQL.
2. Dari folder `api`, reset database dan isi seed:

   ```bash
   npm run db:setup
   ```

3. Jalankan server:

   ```bash
   npm start
   ```

4. Pastikan `http://localhost:3000/health` membalas `200`.

> `npm run db:setup` mengosongkan lalu membuat ulang kelima tabel. Jalankan
> sebelum setiap putaran pengujian agar hitungan data uji tetap tepat.

---

## 2. Impor di Thunder Client

1. Buka panel **Thunder Client** di VS Code.
2. Tab **Env** → **Import** → pilih `SiagaRonda.postman_environment.json`.
3. Tab **Collections** → menu `...` → **Import** → pilih
   `SiagaRonda.postman_collection.json`.
4. Pilih environment **SiagaRonda Lokal**.
5. Jalankan folder **01. Auth** lebih dulu (klik kanan → **Run Folder**),
   lalu folder **02** sampai **09** berurutan.

Thunder Client juga menyediakan **Run Collection** untuk menjalankan seluruh
folder sekaligus. Jika tombol tersebut tidak tersedia pada versi ekstensi
Anda, jalankan per folder sesuai urutan.

## 3. Impor di Postman

1. **Import** → pilih kedua berkas JSON.
2. Pilih environment **SiagaRonda Lokal** di kanan atas.
3. Buka koleksi → **Run** (Collection Runner) → **Run SiagaRonda API**.

---

## 4. Variabel yang terisi otomatis

Saat request **01. Login Ketua RT** dijalankan, skrip akan mengisi:

- `tokenKetua`, `tokenWarga1`, `tokenWarga2`, `tokenWarga3`, `tokenWarga3Lama`
- `refreshKetua`, `refreshWarga1`, `refreshWarga2`, `refreshWarga3`
- `tanggalUji` = hari ini + 3 hari, `periodeUji`, `tanggalGanti`
- `usernameWargaUji` dan `usernamePengganti` yang unik

Request berikutnya mengisi `idWarga1`–`idWarga4`, `idWargaUji`, `idJadwal`,
`idKehadiran` (bila ada), `idTukar`, `idTukarBatal`, `idCatatan`, `idPengganti`,
`idJadwalPengganti`, dan `idTukarPengganti`.

Karena itu **jangan melompati folder 01**; tanpa login, token masih kosong.

Setiap akun punya request refresh cepat di folder 01: **06** untuk `warga03`,
**09** Ketua RT, **10** `warga01`, dan **11** `warga02`. Saat muncul
`ACCESS_TOKEN_EXPIRED` (access token lewat 15 menit), jalankan request refresh
untuk akun tersebut — tidak perlu login ulang. Refresh token berlaku 7 hari dan
otomatis diperbarui setiap kali dipakai.

---

## 5. Cakupan folder

| Folder | Request | Fokus |
|---|---|---|
| 01. Auth | 11 | Login 4 akun, profil, rotasi & refresh cepat per akun, token lama ditolak |
| 02. Warga | 7 | CRUD, pencarian, guard role, validasi username/password |
| 03. Jadwal Ronda | 8 | CRUD, anti-bentrok, tanggal lampau, akses peserta |
| 04. Kehadiran | 7 | Catat, duplikat, non-peserta, riwayat, guard role |
| 05. Tukar Giliran | 12 | Kandidat, ajukan, ubah, setujui, peserta & kehadiran berpindah, batal |
| 06. Catatan Kejadian | 6 | Buat, hak milik, pencarian, path traversal foto |
| 07. Rekap & Ekspor | 5 | Ringkasan, detail, guard role, CSV, periode kosong |
| 08. Aturan Hapus | 12 | Soft/hard delete, auto-tolak tukar, cascade, guard jadwal |
| 09. Lain-lain | 4 | 404, logout, refresh & access token setelah logout ditolak |

Setiap request punya test `HTTP <kode>` dan sebagian mengecek isi respons
(role, jumlah peserta, status, isi CSV, dan sebagainya). Hasil yang diharapkan:
**semua test hijau** dan tidak ada request berstatus tak terduga.

Folder 01 memakai akun `warga03` untuk membuktikan dua hal sekaligus:
`refreshToken` lama ditolak `401`, dan `accessToken` lama juga ditolak `401`
setelah rotasi. Folder 09 mengulang pemeriksaan yang sama setelah logout.
Token yang masih berlaku diperbarui otomatis ke variabel environment, jadi
folder 02–08 tetap berjalan normal.

---

## 6. Referensi endpoint

Contoh body dan bentuk respons setiap endpoint ada di
[`../docs/API.md`](../docs/API.md). Daftar method + path lengkap (akses dan
query) ada di tabel *Daftar Endpoint* pada [`../README.md`](../README.md),
dan contoh yang bisa langsung dijalankan ada di koleksi Thunder Client di
folder ini:

- Health: `GET /health`, `GET /health/db`
- Auth: login, refresh, logout, me
- Warga: list, create, detail, update, delete
- Jadwal: list, saya, detail, create, update, delete
- Kehadiran: saya, per jadwal, list, detail, create, update, delete
- Tukar: list, kandidat, detail, create, update, delete, keputusan (PUT)
- Catatan: list, detail, create, update, delete
- Rekap: ringkasan, detail, ekspor CSV

---

## 7. Hal yang sering gagal

Pesan `401` berikut **normal** dan bukan bug: access token memang hanya berlaku
15 menit (FR-AUTH-12). Alat uji seperti Thunder Client/Postman tidak punya kode
yang menyegarkan token otomatis, berbeda dengan aplikasi Android nanti
(lihat [`../docs/API.md`](../docs/API.md) bagian *Siklus token & refresh*). Jadi setiap kali token
kedaluwarsa, jalankan ulang folder **01. Auth** — cukup beberapa detik.

| Gejala | Penyebab / solusi |
|---|---|
| `401` di hampir semua request | Folder 01 belum dijalankan atau environment belum dipilih |
| `401` `{"code":"ACCESS_TOKEN_EXPIRED"}` | Access token lebih dari 15 menit; jalankan refresh cepat akun terkait (folder 01 nomor 06/09/10/11) |
| `401` `{"code":"SESSION_REVOKED"}` | Memakai token lama setelah refresh/logout; pakai token yang baru |
| `401` saat uji "Refresh Token Lama Ditolak" | **Itu yang diharapkan** (harap `401`) |
| `409` saat tambah warga | Database belum di-reset; jalankan `npm run db:setup` |
| `400` tanggal jadwal | `tanggalUji` tidak terisi; jalankan ulang request 01 |
| Data rekap tidak sesuai | Ada data sisa dari pengujian sebelumnya; reset database |
| CSV tidak bisa dibuka | Respons CSV disimpan manual dari tab Body, bukan file fisik |
