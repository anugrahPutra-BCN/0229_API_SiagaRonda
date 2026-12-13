# Pemetaan Functional Requirements (FR) ke Implementasi

Dokumen ini memetakan setiap FR pada SRS SiagaRonda ke implementasi backend.
Status:

- **✅ API** — sudah tersedia dan diuji pada repo API.
- **📱 Android** — tanggung jawab aplikasi Android (penyimpanan lokal, dialog,
  indikator loading, atau tampilan). Belum termasuk repo API.
- **🔒 Aturan** — aturan bisnis yang ditegakkan backend.

## A. Autentikasi & Hak Akses (AUTH)

| FR | Kebutuhan | Implementasi | Status |
|---|---|---|---|
| AUTH-01 | Login username + password | `POST /api/auth/login` | ✅ API |
| AUTH-02 | Register akun Warga oleh Ketua RT; akun Ketua RT lewat seed | `POST /api/warga` (Ketua RT) + `db/seed.js` | ✅ API |
| AUTH-03 | Validasi username/password di backend | `bcrypt.compare` + JWT | ✅ API |
| AUTH-04 | JWT access token + refresh token | `src/utils/jwt.js` | ✅ API |
| AUTH-05 | Perbarui access token otomatis; gagal → halaman login | `POST /api/auth/refresh`; pemanggilan otomatis & navigasi login di Android | ✅ API / 📱 Android |
| AUTH-06 | Logout menghapus token lokal & mencabut refresh token server | `POST /api/auth/logout`; hapus DataStore di Android | ✅ API / 📱 Android |
| AUTH-07 | Hak akses role Ketua RT dan Warga | `ENUM role` + `authorize()` | ✅ API |
| AUTH-08 | Tampilan halaman/menu sesuai role | Navigasi Compose berdasarkan role | 📱 Android |
| AUTH-09 | Batasi fitur yang tidak sesuai hak akses | `authorize()` pada setiap route | ✅ API |
| AUTH-10 | Validasi token & hak akses pada endpoint | `authenticate` + `authorize` | ✅ API |
| AUTH-11 | Pesan kesalahan saat login gagal | Response `401` dengan pesan | ✅ API |
| AUTH-12 | Access token 15 menit, refresh token 7 hari | `JWT_ACCESS_EXPIRES=15m`, `JWT_REFRESH_EXPIRES=7d` | ✅ API |

## B. Manajemen Data Warga (WRG)

| FR | Kebutuhan | Implementasi | Status |
|---|---|---|---|
| WRG-01 | Tambah warga + akun login; username unik; sandi minimal 8 | `POST /api/warga` + validasi + bcrypt | ✅ API |
| WRG-02 | Daftar dan detail warga | `GET /api/warga`, `GET /api/warga/:id` | ✅ API |
| WRG-03 | Perbarui data warga | `PUT /api/warga/:id` | ✅ API |
| WRG-04 | Hapus setelah konfirmasi; tolak jika masih terjadwal mendatang `terjadwal` | `DELETE /api/warga/:id`; dialog konfirmasi di Android | ✅ API / 📱 Android |
| WRG-05 | Pencarian berdasarkan nama/informasi lain | `?search=` (nama, username, no. HP, alamat) | ✅ API |
| WRG-06 | Pengelolaan hanya Ketua RT | `authorize('ketua_rt')` | ✅ API |

Catatan: warga yang memiliki riwayat ronda dinonaktifkan (`aktif = 0`),
bukan dihapus permanen, sesuai alur SRS butir 8.

## C. Manajemen Jadwal Ronda (JDW)

| FR | Kebutuhan | Implementasi | Status |
|---|---|---|---|
| JDW-01 | Tambah jadwal: tanggal ≥ hari ini, shift 1/2, pos, minimal 1 warga | `POST /api/jadwal` + validasi | ✅ API |
| JDW-02 | Daftar dan detail jadwal | `GET /api/jadwal`, `GET /api/jadwal/:id` | ✅ API |
| JDW-03 | Warga melihat jadwal yang menjadi tanggung jawabnya | `GET /api/jadwal/saya` | ✅ API |
| JDW-04 | Perbarui jadwal | `PUT /api/jadwal/:id` | ✅ API |
| JDW-05 | Hapus setelah konfirmasi; kehadiran & tukar ikut terhapus | `DELETE /api/jadwal/:id` + FK `ON DELETE CASCADE`; dialog di Android | ✅ API / 📱 Android |
| JDW-06 | Pencarian tanggal/shift/informasi warga | `?tanggal=&shift=&search=` | ✅ API |
| JDW-07 | Pengelolaan hanya Ketua RT | `authorize('ketua_rt')` | ✅ API |
| JDW-08 | Tolak warga yang sama pada dua jadwal tanggal + shift sama | Validasi service layer atas `peserta_ids` (FR-JDW-08) | ✅ API / 🔒 |

## D. Manajemen Kehadiran (ABS)

| FR | Kebutuhan | Implementasi | Status |
|---|---|---|---|
| ABS-01 | Catat kehadiran berdasarkan jadwal | `POST /api/kehadiran` | ✅ API |
| ABS-02 | Daftar dan detail kehadiran bagi Ketua RT | `GET /api/kehadiran`, `GET /api/kehadiran/:id`, `GET /api/kehadiran/jadwal/:jadwalId` | ✅ API |
| ABS-03 | Warga melihat riwayat kehadiran sendiri | `GET /api/kehadiran/saya` | ✅ API |
| ABS-04 | Ketua RT memperbarui kehadiran | `PUT /api/kehadiran/:id` | ✅ API |
| ABS-05 | Ketua RT menghapus kehadiran setelah konfirmasi | `DELETE /api/kehadiran/:id`; dialog di Android | ✅ API / 📱 Android |
| ABS-06 | Pencarian nama, tanggal, atau status | `?search=&tanggal=&status=` | ✅ API |
| ABS-07 | Pengelolaan hanya Ketua RT | `authorize('ketua_rt')` | ✅ API |

Nilai status: `hadir`, `izin`, `sakit`, `tidak_hadir`. SRS tidak merinci nilai
status kehadiran; empat nilai ini dipakai agar rekap dapat dihitung.

## E. Manajemen Tukar Giliran (TKG)

| FR | Kebutuhan | Implementasi | Status |
|---|---|---|---|
| TKG-01 | Warga mengajukan tukar untuk jadwalnya + calon pengganti + alasan | `POST /api/tukar-giliran` | ✅ API |
| TKG-02 | Daftar/detail sesuai hak akses | `GET /api/tukar-giliran`, `GET /api/tukar-giliran/:id` | ✅ API |
| TKG-03 | Pengaju memperbarui selama `menunggu` | `PUT /api/tukar-giliran/:id` | ✅ API |
| TKG-04 | Pengaju membatalkan selama `menunggu` setelah konfirmasi | `DELETE /api/tukar-giliran/:id`; dialog di Android | ✅ API / 📱 Android |
| TKG-05 | Calon pengganti menyetujui/menolak | `PUT /api/tukar-giliran/:id/keputusan` body `{keputusan: disetujui/ditolak}` (SRS B.5 no. 21) | ✅ API |
| TKG-06 | Persetujuan mengganti peserta + menyesuaikan kehadiran dalam satu transaksi | Transaksi database pada controller `setujui` | ✅ API / 🔒 |
| TKG-07 | Pencarian nama, tanggal, status | `?search=&status=&periode=` | ✅ API |
| TKG-08 | Batas hak akses pengelolaan | Pengecekan pengaju/pengganti di controller | ✅ API |
| TKG-09 | Validasi jadwal milik pengaju, belum lewat, `terjadwal`, alasan, pengganti ≠ pengaju, tidak bentrok | `validatePengajuan()` | ✅ API / 🔒 |

Ketua RT hanya dapat melihat dan mencari seluruh pengajuan (TKG-08). Ini
mengikuti bagian 3.5.3 SRS, bukan deskripsi UI 4.1 yang menyebut Ketua RT dapat
menyetujui/menolak. Bila warga dinonaktifkan, pengajuan tukar yang masih
`menunggu` dan melibatkan warga tersebut otomatis berstatus `ditolak` agar
tidak menggantung.

## F. Manajemen Catatan Kejadian (CKJ)

| FR | Kebutuhan | Implementasi | Status |
|---|---|---|---|
| CKJ-01 | Warga membuat catatan kejadian | `POST /api/catatan` | ✅ API |
| CKJ-02 | Warga & Ketua RT melihat daftar/detail | `GET /api/catatan`, `GET /api/catatan/:id` | ✅ API |
| CKJ-03 | Warga memperbarui catatan miliknya | `PUT /api/catatan/:id` + cek pemilik | ✅ API |
| CKJ-04 | Warga menghapus catatan miliknya | `DELETE /api/catatan/:id` + cek pemilik; dialog di Android | ✅ API / 📱 Android |
| CKJ-05 | Pencarian judul/tanggal/informasi relevan | `?search=&periode=&from=&to=` | ✅ API |
| CKJ-06 | Foto lewat Photo Picker, JPG/PNG, maks 5 MB | Photo Picker + validasi tipe/ukuran di Android | 📱 Android |
| CKJ-07 | Foto disimpan lokal; nama berkas dicatat di data catatan | `nama_file_foto` di database; penyimpanan berkas di Android | ✅ API / 📱 Android |
| CKJ-08 | Data catatan dikirim via REST API ke MySQL | `POST/PUT /api/catatan` | ✅ API |
| CKJ-09 | Batasi pembuatan/perubahan/penghapusan pada Warga pemilik | `authorize('warga')` + cek `id_user` | ✅ API |
| CKJ-10 | Ketua RT & Warga dapat melihat; foto hanya di perangkat asal | `GET /api/catatan` untuk semua role; foto tidak diunggah | ✅ API / 📱 Android |

## G. Ekspor & Rekap Kehadiran (REK)

| FR | Kebutuhan | Implementasi | Status |
|---|---|---|---|
| REK-01 | Melihat rekap kehadiran | `GET /api/rekap` | ✅ API |
| REK-02 | Rekap berdasarkan periode | `?periode=YYYY-MM` | ✅ API |
| REK-03 | Ekspor CSV `rekap_ronda_YYYY-MM.csv` ke penyimpanan lokal | `GET /api/rekap/export` menghasilkan CSV; Android menyimpan ke storage lokal | ✅ API / 📱 Android |
| REK-04 | Daftar berkas rekap yang telah diekspor | File browser lokal di Android | 📱 Android |
| REK-05 | Membaca/menampilkan kembali isi berkas | Baca file lokal di Android | 📱 Android |
| REK-06 | Batasi rekap/ekspor hanya Ketua RT | `authorize('ketua_rt')` | ✅ API |
| REK-07 | Hapus berkas setelah konfirmasi | Hapus file lokal + dialog di Android | 📱 Android |
| REK-08 | Periode kosong: tampilkan pesan, tidak membuat berkas kosong | API membalas `404`; Android menampilkan pesan | ✅ API / 📱 Android |

## H. Non-Functional Requirements yang Relevan

| Kategori | Kebutuhan | Implementasi | Status |
|---|---|---|---|
| Performance | Respons maksimal 2 detik | Query sederhana + indeks pada kolom pencarian/FK | ✅ API |
| Usability | Indikator loading, pesan error + coba lagi | Komponen Compose | 📱 Android |
| Usability | Konfirmasi sebelum hapus | Dialog Compose | 📱 Android |
| Usability | Validasi input di klien | Validasi form Compose | 📱 Android |
| Architecture | MVVM | ViewModel + StateFlow di Android | 📱 Android |
| Compatibility | Android API 26+ | `minSdk 26` | 📱 Android |
| Security | Password di-hash, token kedaluwarsa, role divalidasi | bcrypt + JWT + middleware | ✅ API |
| Security | Query parameterized | `mysql2` prepared statement | ✅ API |
| Reliability | Transaksi untuk operasi multi-tabel | Tukar giliran, hapus/ubah jadwal | ✅ API |

## Catatan Cakupan Repo

Repo API ini mencakup seluruh kebutuhan server-side. FR yang bertanda
**📱 Android** harus diimplementasikan pada aplikasi Android karena menyangkut
tampilan, dialog konfirmasi, penyimpanan foto/CSV lokal, dan navigasi berbasis
role. Sesuai SRS, foto dan berkas CSV **tidak** disimpan di server.
