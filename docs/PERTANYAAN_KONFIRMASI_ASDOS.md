# Pertanyaan Konfirmasi ke Asdos — SiagaRonda

Dokumen ini berisi pertanyaan untuk mengonfirmasi bagian SRS yang belum
dirinci, saling bertentangan, atau merupakan keputusan teknis implementasi.
Setiap pertanyaan menyertakan kondisi implementasi saat ini agar asdos dapat
langsung menyetujui atau mengoreksi.

## Teks Pembuka (siap kirim)

> Selamat siang Pak/Bu [nama asdos]. Saya [nama], mahasiswa PAM yang mengerjakan
> aplikasi SiagaRonda. Saya sudah menyelesaikan backend berdasarkan SRS. Ada
> beberapa hal yang belum dirinci atau berbeda antar bagian SRS; saya mohon
> konfirmasi agar implementasi dan laporan saya sesuai. Jawaban singkat per
> nomor sudah sangat membantu. Terima kasih.

## A. Prioritas Utama (berdampak ke struktur dan penilaian)

1. **Penyimpanan peserta jadwal.** Implementasi memakai tepat **5 tabel** sesuai
   SRS B.4.1. Karena kamus data `JADWAL_RONDA` tidak memuat kolom penghubung ke
   warga, daftar peserta disimpan sebagai array ID pada kolom JSON
   `jadwal_ronda.peserta_ids` (FR-JDW-01/03/06/08 dan FR-TKG-06), lalu
   divalidasi di service layer. Apakah pendekatan ini dapat diterima, atau
   peserta harus dinormalisasi ke tabel relasi tersendiri?

2. **Otoritas tukar giliran.** Bagian 3.5.3 menyatakan calon pengganti yang
   menyetujui/menolak, sedangkan Ketua RT hanya memantau. Namun bagian 4.1
   menyebut Ketua RT dapat menyetujui/menolak. Mana yang harus dipakai?
   (Saat ini mengikuti 3.5.3: calon pengganti.)

3. **Nilai status kehadiran.** SRS tidak merinci nilai enum. Saat ini dipakai
   `hadir`, `izin`, `sakit`, dan `tidak_hadir`. Apakah sesuai, atau perlu nilai
   lain (misalnya `alpa` atau `terlambat`)?

4. **Rumus rekap kehadiran.** Saat ini persentase = `hadir / total tugas × 100`;
   izin, sakit, dan belum dicatat tidak dihitung hadir. Apakah benar? Apakah
   peserta yang belum dicatat setelah jadwal lewat dihitung `tidak_hadir` atau
   tetap `belum dicatat`?

5. **Isi dan format CSV.** SRS hanya menetapkan nama `rekap_ronda_YYYY-MM.csv`,
   tidak merinci kolom. Kolom saat ini: Nama, Username, Total Tugas, Hadir,
   Izin, Sakit, Tidak Hadir, Belum Dicatat, Persentase Kehadiran (%). Apakah
   dapat diterima? Pemisah koma atau titik koma (agar rapi di Excel Indonesia)?

6. **Siapa yang membuat berkas CSV.** SRS mewajibkan backend API dan berkas
   disimpan lokal di perangkat. Saat ini API mengembalikan isi CSV, lalu
   aplikasi menyimpannya ke storage lokal. Apakah desain ini sesuai, atau
   berkas harus dibuat sepenuhnya di sisi aplikasi?

7. **Periode rekap.** Periode dihitung dari tanggal jadwal (bukan tanggal
   pencatatan kehadiran). Apakah benar? Apakah jadwal berstatus `dibatalkan`
   tetap dihitung dalam total tugas? Apakah warga tanpa tugas pada periode itu
   tetap ditampilkan dengan nilai 0?

## B. Aturan Bisnis yang Belum Eksplisit

8. **Status jadwal.** Nilai saat ini `terjadwal`, `selesai`, `dibatalkan`.
   Apakah lengkap? Perubahan status otomatis berdasarkan tanggal atau manual
   oleh Ketua RT? Apakah jadwal boleh ditandai selesai sebelum semua kehadiran
   dicatat?

9. **Arti tanggal pada Shift 2.** Untuk jadwal 10 Desember Shift 2
   (00.00–03.00), apakah maksudnya dini hari tanggal 10 atau setelah Shift 1
   tanggal 10 (yaitu 00.00 tanggal 11)? (Saat ini tanggal dianggap tanggal
   kalender jadwal.)

10. **Waktu pencatatan kehadiran.** Boleh dicatat sebelum jadwal berlangsung?
    Boleh untuk jadwal berstatus `dibatalkan`? (Saat ini boleh selama peserta
    terdaftar.)

11. **Penghapusan warga.** Jika warga punya riwayat, saat ini hanya
    dinonaktifkan (`aktif = 0`) agar riwayat dan rekap tidak hilang; hapus
    permanen hanya jika belum punya riwayat. Ini mengikuti langkah 8 SRS
    3.2.2 ("menghapus atau menonaktifkan data sesuai keterkaitannya dengan
    riwayat ronda"). Apakah boleh? Apakah warga nonaktif harus tetap tampil
    di daftar (dengan penanda), tetap muncul di jadwal/rekap lama, dan perlu
    fitur mengaktifkan kembali?

12. **Pembatalan tukar giliran.** Saat pengaju membatalkan, apakah baris
    pengajuan dihapus atau disimpan dengan status `dibatalkan`? (Saat ini
    dihapus, karena enum SRS hanya `menunggu`, `disetujui`, `ditolak`.)

13. **Pengajuan tukar ganda dan batas waktu.** Saat ini satu warga hanya boleh
    punya satu pengajuan `menunggu` per jadwal; jika satu disetujui, pengajuan
    lain untuk jadwal itu otomatis ditolak. Apakah sesuai? Apakah jadwal hari
    ini (yang belum lewat) termasuk "jadwal yang akan datang"?

14. **Peserta jadwal.** Apakah satu jadwal boleh berisi lebih dari satu warga?
    Ada batas maksimal? Apakah Ketua RT boleh menjadi peserta? (Saat ini
    minimal 1, tanpa batas maksimal, hanya role Warga.)

15. **Dua shift pada tanggal yang sama.** Apakah satu warga boleh bertugas
    Shift 1 dan Shift 2 pada tanggal yang sama? (Saat ini boleh; bentrok hanya
    jika tanggal + shift sama.)

16. **Catatan kejadian dan foto.** Apakah Ketua RT boleh membuat/menghapus
    catatan? (Saat ini hanya Warga yang membuat; ubah/hapus hanya pemilik.)
    Foto disimpan lokal di perangkat pembuat, sehingga Ketua RT di perangkat
    lain tidak dapat melihat foto. Apakah itu sesuai, atau foto perlu diunggah?

17. **Register dan kebijakan kata sandi.** Konfirmasi: akun Warga hanya dibuat
    oleh Ketua RT (tidak ada pendaftaran mandiri), akun Ketua RT hanya melalui
    seed. Apakah kata sandi minimal 8 karakter tanpa aturan kompleksitas sudah
    cukup? Username 3–50 karakter (huruf, angka, titik, garis bawah) dan unik —
    apakah cukup?

## C. Teknis dan Format

18. **Penamaan kolom.** Implementasi kini memakai nama kamus data SRS persis
    (`id_user`, `id_jadwal`, `id_kehadiran`, `alamat_blok`, `aktif`,
    `status_kehadiran`, `waktu_pencatatan`, `id_tukar`, `status_pengajuan`,
    `id_catatan`, `nama_file_foto`). Kolom tambahan di luar kamus hanya:
    `jadwal_ronda.pos` (FR-JDW-01), `jadwal_ronda.peserta_ids`
    (FR-JDW-01/03, FR-TKG-06), dan kolom teknis sesi `refresh_token_hash`,
    `refresh_token_expires_at`, `session_version` (FR-AUTH-05/06). Apakah
    tambahan ini dapat diterima?

19. **Zona waktu dan format tanggal.** Semua waktu memakai WIB (UTC+7); tanggal
    `YYYY-MM-DD`; tanggal + jam `YYYY-MM-DD HH:mm:ss`. Apakah setuju?

20. **Lokasi berkas CSV.** Berkas rekap disimpan di storage internal aplikasi
    atau folder Downloads? FR-REK-04/05 meminta daftar dan baca ulang dari
    dalam aplikasi.

21. **Pagination dan pencarian.** SRS tidak menyebut pagination; saat ini daftar
    mengembalikan semua data. Perlu pagination? Pencarian saat ini sebagian
    (`LIKE`) dan tidak peka huruf besar/kecil — apakah cukup?

## Catatan

Jika waktu asdos terbatas, mohon prioritaskan nomor **1–7** karena berdampak
langsung pada struktur database, hak akses, dan isi laporan.
