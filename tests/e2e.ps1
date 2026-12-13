$ErrorActionPreference = 'Stop'
# Uji end-to-end API SiagaRonda.
# Prasyarat: MySQL aktif, database sudah di-seed (npm run db:setup).
# Jalankan dari folder api: npm run test:e2e
$base = 'http://localhost:3000'
$proc = Start-Process node -ArgumentList 'src/index.js' -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 2

$script:pass = 0
$script:fail = 0

function Check($name, $cond, $detail = '') {
  if ($cond) {
    $script:pass++
    Write-Output "PASS  $name"
  } else {
    $script:fail++
    Write-Output "FAIL  $name  $detail"
  }
}

function Call($method, $path, $token = $null, $body = $null) {
  $headers = @{}
  if ($token) { $headers.Authorization = "Bearer $token" }
  $params = @{
    Method      = $method
    Uri         = "$base$path"
    Headers     = $headers
    UseBasicParsing = $true
  }
  if ($null -ne $body) {
    $params.ContentType = 'application/json'
    $params.Body = ($body | ConvertTo-Json -Depth 10 -Compress)
  }
  try {
    $r = Invoke-WebRequest @params
    $json = $null
    try { $json = $r.Content | ConvertFrom-Json } catch {}
    return [pscustomobject]@{ ok = $true; status = [int]$r.StatusCode; body = $json; raw = $r.Content; headers = $r.Headers }
  } catch {
    $resp = $_.Exception.Response
    $status = if ($resp) { [int]$resp.StatusCode } else { 0 }
    $text = $_.ErrorDetails.Message
    if (-not $text -and $resp) {
      $stream = $resp.GetResponseStream()
      if ($stream) {
        $reader = New-Object System.IO.StreamReader($stream)
        $text = $reader.ReadToEnd()
        $reader.Close()
      }
    }
    $json = $null
    try { $json = $text | ConvertFrom-Json } catch {}
    return [pscustomobject]@{ ok = $false; status = $status; body = $json; raw = $text; headers = $null }
  }
}

function Login($username, $password) {
  $r = Call POST '/api/auth/login' $null @{ username = $username; password = $password }
  if (-not $r.ok) { throw "Login $username gagal: $($r.status) $($r.raw)" }
  return $r.body.data
}

try {
  Write-Output '=== AUTENTIKASI ==='
  $ketua = Login 'ketuart' 'KetuaRT123!'
  $w1 = Login 'warga01' 'Warga123!'
  $w2 = Login 'warga02' 'Warga123!'
  $w3 = Login 'warga03' 'Warga123!'
  Check 'login ketua_rt' ($ketua.user.role -eq 'ketua_rt')
  Check 'login warga' ($w1.user.role -eq 'warga')

  $kt = $ketua.accessToken
  $t1 = $w1.accessToken
  $t2 = $w2.accessToken
  $t3 = $w3.accessToken

  # Rotasi refresh token: sesi lama harus langsung berakhir, tidak menunggu
  # access token kedaluwarsa (FR-AUTH-05, SEC-07).
  $refreshLama = $w3.refreshToken
  $rotasi = Call POST '/api/auth/refresh' $null @{ refreshToken = $refreshLama }
  Check 'Refresh token menghasilkan token baru (200)' ($rotasi.ok -and $rotasi.body.data.accessToken)
  $rotasiLagi = Call POST '/api/auth/refresh' $null @{ refreshToken = $refreshLama }
  Check 'Refresh token lama ditolak setelah rotasi (401)' ($rotasiLagi.status -eq 401)
  $aksesLama = Call GET '/api/jadwal' $t3
  Check 'Access token lama ditolak setelah rotasi (401)' ($aksesLama.status -eq 401)
  $t3 = $rotasi.body.data.accessToken
  $w3 = [pscustomobject]@{
    accessToken  = $t3
    refreshToken = $rotasi.body.data.refreshToken
  }
  $aksesBaru = Call GET '/api/jadwal' $t3
  Check 'Access token hasil rotasi dapat dipakai (200)' ($aksesBaru.ok)

  Write-Output '=== WARGA (CRUDS + guard) ==='
  $list = Call GET '/api/warga' $kt
  Check 'Ketua RT dapat melihat daftar warga' ($list.ok -and $list.body.data.Count -ge 8)
  $denied = Call GET "/api/warga/$($w1.user.id)" $t1
  Check 'Warga ditolak melihat detail data warga (403)' ($denied.status -eq 403)

  $createdWarga = Call POST '/api/warga' $kt @{
    nama = 'Warga Uji Otomatis'; username = 'wargauji'; password = 'Warga123!'
    noHp = '081299999999'; alamat = 'Blok Uji No. 9'
  }
  Check 'Ketua RT dapat menambah warga (201)' ($createdWarga.status -eq 201)
  $ujiId = $createdWarga.body.data.id

  $search = Call GET '/api/warga?search=Uji' $kt
  Check 'Pencarian warga berfungsi' ($search.ok -and $search.body.data.Count -eq 1)

  $dupUser = Call POST '/api/warga' $kt @{
    nama = 'Duplikat'; username = 'wargauji'; password = 'Warga123!'
    noHp = '081288888888'; alamat = 'Blok Uji No. 10'
  }
  Check 'Username duplikat ditolak (409)' ($dupUser.status -eq 409)

  $shortPw = Call POST '/api/warga' $kt @{
    nama = 'Pendek'; username = 'wargapendek'; password = '1234567'
    noHp = '081277777777'; alamat = 'Blok Uji No. 11'
  }
  Check 'Password < 8 karakter ditolak (400)' ($shortPw.status -eq 400)

  $updatedWarga = Call PUT "/api/warga/$ujiId" $kt @{ nama = 'Warga Uji Diperbarui' }
  Check 'Ketua RT dapat mengubah warga' ($updatedWarga.ok -and $updatedWarga.body.data.nama -eq 'Warga Uji Diperbarui')

  $ids = @{}
  foreach ($row in (Call GET '/api/warga?includeInactive=1' $kt).body.data) {
    $ids[$row.username] = $row.id
  }
  Check 'ID warga seed tersedia' ($ids.ContainsKey('warga01') -and $ids.ContainsKey('warga02') -and $ids.ContainsKey('warga03'))

  Write-Output '=== JADWAL RONDA ==='
  $tanggal = (Get-Date).AddDays(3).ToString('yyyy-MM-dd')
  $periode = $tanggal.Substring(0, 7)
  $createdJadwal = Call POST '/api/jadwal' $kt @{
    tanggal = $tanggal; shift = 'shift_1'; pos = 'Pos Utama'
    peserta = @($ids['warga01'], $ids['warga03'])
  }
  Check 'Ketua RT dapat membuat jadwal (201)' ($createdJadwal.status -eq 201)
  $jadwalId = $createdJadwal.body.data.id
  Check 'Jadwal memuat dua peserta' ($createdJadwal.body.data.peserta.Count -eq 2)

  $conflictJadwal = Call POST '/api/jadwal' $kt @{
    tanggal = $tanggal; shift = 'shift_1'; pos = 'Pos Lain'
    peserta = @($ids['warga01'])
  }
  Check 'Warga bentrok tanggal+shift ditolak (409)' ($conflictJadwal.status -eq 409)

  $pastJadwal = Call POST '/api/jadwal' $kt @{
    tanggal = (Get-Date).AddDays(-2).ToString('yyyy-MM-dd'); shift = 'shift_2'; pos = 'Pos Lama'
    peserta = @($ids['warga04'])
  }
  Check 'Tanggal lampau ditolak (400)' ($pastJadwal.status -eq 400)

  $wargaCreateJadwal = Call POST '/api/jadwal' $t1 @{
    tanggal = $tanggal; shift = 'shift_2'; pos = 'Pos X'; peserta = @($ids['warga04'])
  }
  Check 'Warga ditolak membuat jadwal (403)' ($wargaCreateJadwal.status -eq 403)

  $jadwalAll = Call GET '/api/jadwal' $kt
  Check 'Ketua RT dapat melihat semua jadwal' ($jadwalAll.ok -and $jadwalAll.body.data.Count -ge 1)

  $jadwalWarga = Call GET '/api/jadwal' $t1
  Check 'Warga melihat jadwal miliknya' ($jadwalWarga.ok -and @($jadwalWarga.body.data | Where-Object { $_.id -eq $jadwalId }).Count -eq 1)

  $jadwalLain = Call GET '/api/jadwal' $t2
  Check 'Warga lain tidak melihat jadwal tersebut' (@($jadwalLain.body.data | Where-Object { $_.id -eq $jadwalId }).Count -eq 0)

  $detailJadwal = Call GET "/api/jadwal/$jadwalId" $t3
  Check 'Peserta dapat melihat detail jadwal' ($detailJadwal.ok -and $detailJadwal.body.data.id -eq $jadwalId)

  Write-Output '=== KEHADIRAN ==='
  $catat = Call POST '/api/kehadiran' $kt @{
    jadwalId = $jadwalId; userId = $ids['warga01']; status = 'hadir'
  }
  Check 'Ketua RT mencatat kehadiran (201)' ($catat.status -eq 201)

  $catatDup = Call POST '/api/kehadiran' $kt @{
    jadwalId = $jadwalId; userId = $ids['warga01']; status = 'izin'
  }
  Check 'Kehadiran ganda ditolak (409)' ($catatDup.status -eq 409)

  $catatNonPeserta = Call POST '/api/kehadiran' $kt @{
    jadwalId = $jadwalId; userId = $ids['warga04']; status = 'hadir'
  }
  Check 'Kehadiran non-peserta ditolak (400)' ($catatNonPeserta.status -eq 400)

  $perJadwal = Call GET "/api/kehadiran?jadwalId=$jadwalId" $kt
  $rowW1 = @($perJadwal.body.data | Where-Object { $_.warga.username -eq 'warga01' })[0]
  $rowW3 = @($perJadwal.body.data | Where-Object { $_.warga.username -eq 'warga03' })[0]
  Check 'Kehadiran peserta tampil pada daftar per jadwal' ($rowW1.status -eq 'hadir' -and $null -eq $rowW3)

  $riwayat = Call GET '/api/kehadiran' $t1
  Check 'Warga melihat riwayat kehadiran sendiri' ($riwayat.ok -and $riwayat.body.data.Count -eq 1)
  $riwayatLain = Call GET '/api/kehadiran' $t2
  Check 'Warga lain tidak melihat riwayat tersebut' ($riwayatLain.body.data.Count -eq 0)

  $kehadiranAll = Call GET '/api/kehadiran' $t1
  $kehadiranLuar = @($kehadiranAll.body.data | Where-Object { $_.userId -ne $ids['warga01'] }).Count
  Check 'Warga hanya melihat kehadirannya sendiri' ($kehadiranAll.ok -and $kehadiranAll.body.data.Count -eq 1 -and $kehadiranLuar -eq 0)

  Write-Output '=== TUKAR GILIRAN ==='
  $kandidat = Call GET '/api/warga' $t1
  $kandidatNames = @($kandidat.body.data | ForEach-Object { $_.username })
  Check 'Warga dapat melihat daftar dasar warga untuk pemilih pengganti' ($kandidat.ok -and ($kandidatNames -contains 'warga02'))

  $tukar = Call POST '/api/tukar-giliran' $t1 @{
    jadwalId = $jadwalId; penggantiId = $ids['warga02']; alasan = 'Ada acara keluarga'
  }
  Check 'Warga dapat mengajukan tukar giliran (201)' ($tukar.status -eq 201 -and $tukar.body.data.status -eq 'menunggu')
  $tukarId = $tukar.body.data.id

  $tukarSelf = Call POST '/api/tukar-giliran' $t1 @{
    jadwalId = $jadwalId; penggantiId = $ids['warga02']; alasan = 'Pengajuan kedua'
  }
  Check 'Pengajuan ganda untuk jadwal yang sama ditolak (409)' ($tukarSelf.status -eq 409)

  $tukarEdit = Call PUT "/api/tukar-giliran/$tukarId" $t1 @{ alasan = 'Acara keluarga di luar kota' }
  Check 'Pengaju dapat memperbarui pengajuan' ($tukarEdit.ok -and $tukarEdit.body.data.alasan -eq 'Acara keluarga di luar kota')

  $tukarWrong = Call PUT "/api/tukar-giliran/$tukarId/keputusan" $t3 @{ keputusan = 'disetujui' }
  Check 'Bukan calon pengganti ditolak menyetujui (403)' ($tukarWrong.status -eq 403)

  $tukarList = Call GET '/api/tukar-giliran' $t2
  Check 'Calon pengganti melihat pengajuan masuk' (@($tukarList.body.data | Where-Object { $_.id -eq $tukarId }).Count -eq 1)

  $tukarApprove = Call PUT "/api/tukar-giliran/$tukarId/keputusan" $t2 @{ keputusan = 'disetujui' }
  Check 'Calon pengganti dapat menyetujui' ($tukarApprove.ok -and $tukarApprove.body.data.status -eq 'disetujui')

  $jadwalAfter = Call GET "/api/jadwal/$jadwalId" $kt
  $afterNames = @($jadwalAfter.body.data.peserta | ForEach-Object { $_.username })
  Check 'Persetujuan mengganti peserta pengaju dengan pengganti' (($afterNames -contains 'warga02') -and -not ($afterNames -contains 'warga01'))

  $perJadwalAfter = Call GET "/api/kehadiran?jadwalId=$jadwalId" $kt
  $rowW2 = @($perJadwalAfter.body.data | Where-Object { $_.warga.username -eq 'warga02' })[0]
  Check 'Data kehadiran ikut berpindah ke pengganti' ($rowW2.status -eq 'hadir')

  $tukarCancel = Call POST '/api/tukar-giliran' $t3 @{
    jadwalId = $jadwalId; penggantiId = $ids['warga01']; alasan = 'Ingin menjajal pembatalan'
  }
  Check 'Peserta lain dapat mengajukan tukar baru' ($tukarCancel.status -eq 201)
  $cancelId = $tukarCancel.body.data.id
  $cancelByOther = Call DELETE "/api/tukar-giliran/$cancelId" $t2
  Check 'Bukan pengaju ditolak membatalkan (403)' ($cancelByOther.status -eq 403)
  $cancel = Call DELETE "/api/tukar-giliran/$cancelId" $t3
  Check 'Pengaju dapat membatalkan pengajuan' ($cancel.ok)

  Write-Output '=== CATATAN KEJADIAN ==='
  $catatan = Call POST '/api/catatan' $t2 @{
    judul = 'Lampu pos mati'; deskripsi = 'Lampu penerangan pos depan padam sejak pukul 22.00.'
    waktuKejadian = "$tanggal 22:30:00"; fotoNama = 'foto_001.jpg'
  }
  Check 'Warga dapat membuat catatan kejadian (201)' ($catatan.status -eq 201)
  $catatanId = $catatan.body.data.id

  $catatanKetua = Call POST '/api/catatan' $kt @{
    judul = 'Tidak boleh'; deskripsi = 'Ketua RT tidak membuat catatan.'
    waktuKejadian = "$tanggal 23:00:00"
  }
  Check 'Ketua RT ditolak membuat catatan (403)' ($catatanKetua.status -eq 403)

  $catatanList = Call GET '/api/catatan?search=Lampu' $t3
  Check 'Semua pengguna dapat melihat daftar catatan' ($catatanList.ok -and $catatanList.body.data.Count -eq 1 -and $catatanList.body.data[0].isMine -eq $false)

  $catatanEditOther = Call PUT "/api/catatan/$catatanId" $t3 @{ judul = 'Diubah orang lain' }
  Check 'Bukan pemilik ditolak mengubah catatan (403)' ($catatanEditOther.status -eq 403)

  $catatanEdit = Call PUT "/api/catatan/$catatanId" $t2 @{ deskripsi = 'Lampu padam dan sudah dilaporkan ke pengurus.' }
  Check 'Pemilik dapat mengubah catatan' ($catatanEdit.ok -and $catatanEdit.body.data.deskripsi -like 'Lampu padam*')

  $catatanBadFoto = Call PUT "/api/catatan/$catatanId" $t2 @{ fotoNama = '../../etc/passwd' }
  Check 'Nama berkas foto berbahaya ditolak (400)' ($catatanBadFoto.status -eq 400)

  Write-Output '=== REKAP & EKSPOR ==='
  $rekap = Call GET "/api/rekap?periode=$periode" $kt
  $ringkasan = $rekap.body.data.ringkasan
  Check 'Ketua RT dapat melihat rekap periode' ($rekap.ok -and $ringkasan.totalTugas -eq 2 -and $ringkasan.hadir -eq 1 -and $ringkasan.belumDicatat -eq 1)

  $rekapDetail = Call GET '/api/rekap?periode=2030-01' $kt
  Check 'Periode tanpa data ditandai kosong pada rekap' ($rekapDetail.ok -and $rekapDetail.body.data.ringkasan.kosong -eq $true)

  $rekapWarga = Call GET "/api/rekap?periode=$periode" $t1
  Check 'Warga ditolak mengakses rekap (403)' ($rekapWarga.status -eq 403)

  $csvPath = Join-Path $env:TEMP 'siagaronda_rekap_test.csv'
  $csvResp = $null
  try {
    $csvResp = Invoke-WebRequest -Method GET -Uri "$base/api/rekap?periode=$periode&format=csv" -Headers @{ Authorization = "Bearer $kt" } -UseBasicParsing -OutFile $csvPath
    $csvStatus = 200
  } catch {
    $csvStatus = [int]$_.Exception.Response.StatusCode
  }
  Check 'Ekspor CSV berhasil (200)' ($csvStatus -eq 200)
  $csvText = Get-Content -Raw -Encoding UTF8 $csvPath
  Check 'CSV berisi header dan data warga' ($csvText -like '*Nama,Username,Total Tugas*' -and $csvText -like '*warga02*' -and $csvText -like '*TOTAL*')

  $emptyExport = Call GET '/api/rekap?periode=2030-01&format=csv' $kt
  Check 'Periode kosong tidak membuat berkas (404)' ($emptyExport.status -eq 404 -and $emptyExport.body.message -like '*tidak dibuat*')

  Write-Output '=== ATURAN HAPUS ==='
  # Pengganti yang masih punya pengajuan menunggu harus dinonaktifkan (soft)
  # dan pengajuannya otomatis ditolak agar tidak menggantung.
  $gantiUser = 'pengganti' + (Get-Date).ToString('MMddHHmmss')
  $gantiWarga = Call POST '/api/warga' $kt @{
    nama = 'Pengganti Uji'; username = $gantiUser; password = 'Warga123!'
    noHp = '081266666666'; alamat = 'Blok Uji No. 12'
  }
  $gantiId = $gantiWarga.body.data.id
  $jadwalGanti = Call POST '/api/jadwal' $kt @{
    tanggal = (Get-Date).AddDays(6).ToString('yyyy-MM-dd'); shift = 'shift_1'; pos = 'Pos Uji'
    peserta = @($ids['warga01'])
  }
  $tukarGanti = Call POST '/api/tukar-giliran' $t1 @{
    jadwalId = $jadwalGanti.body.data.id; penggantiId = $gantiId; alasan = 'Uji nonaktif pengganti'
  }
  Check 'Pengajuan tukar untuk pengganti uji dibuat (201)' ($tukarGanti.status -eq 201)
  $hapusGanti = Call DELETE "/api/warga/$gantiId" $kt
  Check 'Warga dengan riwayat tukar dinonaktifkan (soft)' ($hapusGanti.ok -and $hapusGanti.body.data.mode -eq 'soft')
  $tukarDitolak = Call GET '/api/tukar-giliran?status=ditolak' $kt
  $barisDitolak = @($tukarDitolak.body.data | Where-Object { $_.id -eq $tukarGanti.body.data.id })
  Check 'Pengajuan menunggu otomatis ditolak saat pengganti dinonaktifkan' ($barisDitolak.Count -eq 1 -and $barisDitolak[0].status -eq 'ditolak')
  $null = Call DELETE "/api/jadwal/$($jadwalGanti.body.data.id)" $kt

  $hapusWarga = Call DELETE "/api/warga/$($ids['warga03'])" $kt
  Check 'Warga dengan jadwal mendatang tidak dapat dihapus (409)' ($hapusWarga.status -eq 409)

  $hapusJadwal = Call DELETE "/api/jadwal/$jadwalId" $kt
  Check 'Ketua RT dapat menghapus jadwal' ($hapusJadwal.ok)
  $jadwalGone = Call GET "/api/jadwal/$jadwalId" $kt
  Check 'Jadwal terhapus (404)' ($jadwalGone.status -eq 404)
  $kehadiranAfter = Call GET '/api/kehadiran' $kt
  Check 'Kehadiran ikut terhapus saat jadwal dihapus' ($kehadiranAfter.body.data.Count -eq 0)

  $hapusUji = Call DELETE "/api/warga/$ujiId" $kt
  Check 'Warga tanpa riwayat dapat dihapus permanen' ($hapusUji.ok -and $hapusUji.body.data.mode -eq 'hard')

  $hapusCatatan = Call DELETE "/api/catatan/$catatanId" $t2
  Check 'Pemilik dapat menghapus catatan' ($hapusCatatan.ok)

  Write-Output '=== LAIN-LAIN ==='
  $notFound = Call GET '/api/tidak-ada' $kt
  Check 'Endpoint tidak dikenal menghasilkan 404' ($notFound.status -eq 404)

  $logout = Call POST '/api/auth/logout' $null @{ refreshToken = $w3.refreshToken }
  $refreshAfter = Call POST '/api/auth/refresh' $null @{ refreshToken = $w3.refreshToken }
  Check 'Logout mencabut refresh token (401)' ($logout.ok -and $refreshAfter.status -eq 401)
  $meAfterLogout = Call GET '/api/jadwal' $t3
  Check 'Access token ditolak setelah logout (401)' ($meAfterLogout.status -eq 401)

  Write-Output ''
  Write-Output "HASIL: $script:pass lulus, $script:fail gagal"
  if ($script:fail -gt 0) { exit 1 }
}
finally {
  Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
}
