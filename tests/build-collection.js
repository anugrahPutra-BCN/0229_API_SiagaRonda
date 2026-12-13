/**
 * Generator koleksi pengujian API SiagaRonda (Postman v2.1 + Environment).
 * Format ini dapat diimpor ke Postman maupun Thunder Client.
 *
 * Jalankan dari folder api: node tests/build-collection.js
 */
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const OUT_DIR = __dirname;
fs.mkdirSync(OUT_DIR, { recursive: true });

const BASE = '{{baseUrl}}';

/** token key -> nama environment variable */
const TOKEN = {
  ketua: 'tokenKetua',
  w1: 'tokenWarga1',
  w2: 'tokenWarga2',
  w3: 'tokenWarga3',
  w3lama: 'tokenWarga3Lama',
};

function postmanItem({ name, method, path, token, json, raw, expect, script = [], desc }) {
  const header = [];
  if (token) {
    header.push({
      key: 'Authorization',
      value: `Bearer {{${TOKEN[token]}}}`,
      type: 'text',
    });
  }
  if (json || raw) {
    header.push({ key: 'Content-Type', value: 'application/json', type: 'text' });
  }

  const [pathOnly, queryString] = path.split('?');
  const query = queryString
    ? queryString.split('&').map((pair) => {
        const idx = pair.indexOf('=');
        return {
          key: idx >= 0 ? pair.slice(0, idx) : pair,
          value: idx >= 0 ? pair.slice(idx + 1) : '',
        };
      })
    : [];

  const url = {
    raw: `${BASE}${path}`,
    host: ['{{baseUrl}}'],
    path: pathOnly.split('/').filter(Boolean),
  };
  if (query.length > 0) url.query = query;

  const request = { method, header, url };
  if (json) {
    request.body = {
      mode: 'raw',
      raw: JSON.stringify(json, null, 2),
      options: { raw: { language: 'json' } },
    };
  } else if (raw) {
    request.body = {
      mode: 'raw',
      raw,
      options: { raw: { language: 'json' } },
    };
  }
  if (desc) request.description = desc;

  const exec = [
    `pm.test("HTTP ${expect}", function () {`,
    `  pm.expect(pm.response.code).to.eql(${expect});`,
    `});`,
    ...script,
  ];

  return {
    name,
    event: [
      {
        listen: 'test',
        script: { type: 'text/javascript', exec },
      },
    ],
    request,
  };
}

function folder(name, items) {
  return { name, item: items };
}

// --------------------------------------------------------------------------
// 01. AUTH
// --------------------------------------------------------------------------
const authItems = [
  postmanItem({
    name: '01. Login Ketua RT (harap 200)',
    method: 'POST',
    path: '/api/auth/login',
    json: { username: 'ketuart', password: 'KetuaRT123!' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("tokenKetua", b.data.accessToken);',
      'pm.environment.set("refreshKetua", b.data.refreshToken);',
      'pm.test("Role ketua_rt", function () { pm.expect(b.data.user.role).to.eql("ketua_rt"); });',
      '// Siapkan tanggal uji relatif terhadap hari ini agar tidak pernah lampau.',
      'var d = new Date();',
      'd.setDate(d.getDate() + 3);',
      'function fmt(x) {',
      '  var m = x.getMonth() + 1;',
      '  var day = x.getDate();',
      '  return x.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;',
      '}',
      'var tanggal = fmt(d);',
      'pm.environment.set("tanggalUji", tanggal);',
      'pm.environment.set("periodeUji", tanggal.slice(0, 7));',
      'd.setDate(d.getDate() + 1);',
      'pm.environment.set("tanggalGanti", fmt(d));',
      '// Username unik agar koleksi dapat dijalankan ulang tanpa bentrok.',
      'var akhiran = String(Date.now()).slice(-6);',
      'pm.environment.set("usernameWargaUji", "wargauji" + akhiran);',
      'pm.environment.set("usernamePengganti", "pengganti" + akhiran);',
    ],
    desc: 'FR-AUTH-01. Menyimpan tokenKetua dan menyiapkan tanggal/username uji dinamis.',
  }),
  postmanItem({
    name: '02. Login Warga 01 (harap 200)',
    method: 'POST',
    path: '/api/auth/login',
    json: { username: 'warga01', password: 'Warga123!' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("tokenWarga1", b.data.accessToken);',
      'pm.environment.set("refreshWarga1", b.data.refreshToken);',
      'pm.test("Role warga", function () { pm.expect(b.data.user.role).to.eql("warga"); });',
    ],
  }),
  postmanItem({
    name: '03. Login Warga 02 (harap 200)',
    method: 'POST',
    path: '/api/auth/login',
    json: { username: 'warga02', password: 'Warga123!' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("tokenWarga2", b.data.accessToken);',
      'pm.environment.set("refreshWarga2", b.data.refreshToken);',
    ],
  }),
  postmanItem({
    name: '04. Login Warga 03 (harap 200)',
    method: 'POST',
    path: '/api/auth/login',
    json: { username: 'warga03', password: 'Warga123!' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("tokenWarga3", b.data.accessToken);',
      'pm.environment.set("refreshWarga3", b.data.refreshToken);',
    ],
  }),
  postmanItem({
    name: '05. Sesi Ketua RT Valid di Endpoint Terproteksi (harap 200)',
    method: 'GET',
    path: '/api/jadwal',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Respons berupa array", function () { pm.expect(Array.isArray(b.data)).to.be.true; });',
    ],
  }),
  postmanItem({
    name: '06. Rotasi Refresh Token Warga 03 (harap 200)',
    method: 'POST',
    path: '/api/auth/refresh',
    json: { refreshToken: '{{refreshWarga3}}' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("tokenWarga3Lama", pm.environment.get("tokenWarga3"));',
      'pm.environment.set("refreshWarga3Lama", pm.environment.get("refreshWarga3"));',
      'pm.environment.set("tokenWarga3", b.data.accessToken);',
      'pm.environment.set("refreshWarga3", b.data.refreshToken);',
      'pm.test("Access token baru tersedia", function () { pm.expect(!!b.data.accessToken).to.be.true; });',
    ],
    desc: 'FR-AUTH-05. Refresh token lama dicabut, access token lama ikut tidak berlaku.',
  }),
  postmanItem({
    name: '07. Refresh Token Lama Ditolak (harap 401)',
    method: 'POST',
    path: '/api/auth/refresh',
    json: { refreshToken: '{{refreshWarga3Lama}}' },
    expect: 401,
    desc: 'Membuktikan rotasi refresh token berjalan.',
  }),
  postmanItem({
    name: '08. Access Token Lama Ditolak Setelah Refresh (harap 401)',
    method: 'GET',
    path: '/api/jadwal',
    token: 'w3lama',
    expect: 401,
    desc: 'Sesi lama langsung dicabut, bukan menunggu access token kedaluwarsa.',
  }),
  postmanItem({
    name: '09. Refresh Cepat Ketua RT (harap 200)',
    method: 'POST',
    path: '/api/auth/refresh',
    json: { refreshToken: '{{refreshKetua}}' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("tokenKetua", b.data.accessToken);',
      'pm.environment.set("refreshKetua", b.data.refreshToken);',
      'pm.test("Access token ketua diperbarui", function () { pm.expect(!!b.data.accessToken).to.be.true; });',
    ],
    desc: 'Dipakai saat access token Ketua RT kedaluwarsa: tidak perlu login ulang.',
  }),
  postmanItem({
    name: '10. Refresh Cepat Warga 01 (harap 200)',
    method: 'POST',
    path: '/api/auth/refresh',
    json: { refreshToken: '{{refreshWarga1}}' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("tokenWarga1", b.data.accessToken);',
      'pm.environment.set("refreshWarga1", b.data.refreshToken);',
      'pm.test("Access token warga01 diperbarui", function () { pm.expect(!!b.data.accessToken).to.be.true; });',
    ],
    desc: 'Dipakai saat access token warga01 kedaluwarsa: tidak perlu login ulang.',
  }),
  postmanItem({
    name: '11. Refresh Cepat Warga 02 (harap 200)',
    method: 'POST',
    path: '/api/auth/refresh',
    json: { refreshToken: '{{refreshWarga2}}' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("tokenWarga2", b.data.accessToken);',
      'pm.environment.set("refreshWarga2", b.data.refreshToken);',
      'pm.test("Access token warga02 diperbarui", function () { pm.expect(!!b.data.accessToken).to.be.true; });',
    ],
    desc: 'Dipakai saat access token warga02 kedaluwarsa: tidak perlu login ulang.',
  }),
];

// --------------------------------------------------------------------------
// 02. WARGA
// --------------------------------------------------------------------------
const wargaItems = [
  postmanItem({
    name: '01. Daftar Warga + Segarkan ID Seed (harap 200)',
    method: 'GET',
    path: '/api/warga',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'var seed = {};',
      'b.data.forEach(function (w) { seed[w.username] = w.id; });',
      'pm.environment.set("idWarga1", seed["warga01"]);',
      'pm.environment.set("idWarga2", seed["warga02"]);',
      'pm.environment.set("idWarga3", seed["warga03"]);',
      'pm.environment.set("idWarga4", seed["warga04"]);',
      'pm.test("Minimal 8 warga", function () { pm.expect(b.data.length >= 8).to.be.true; });',
    ],
    desc: 'FR-WRG-01. Sekaligus menyimpan idWarga1..idWarga4 dari data seed.',
  }),
  postmanItem({
    name: '02. Warga Ditolak Melihat Detail Warga (harap 403)',
    method: 'GET',
    path: '/api/warga/{{idWarga1}}',
    token: 'w1',
    expect: 403,
  }),
  postmanItem({
    name: '03. Tambah Warga Uji (harap 201)',
    method: 'POST',
    path: '/api/warga',
    token: 'ketua',
    json: {
      nama: 'Warga Uji Otomatis',
      username: '{{usernameWargaUji}}',
      password: 'Warga123!',
      noHp: '081299999999',
      alamat: 'Blok Uji No. 9',
    },
    expect: 201,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("idWargaUji", b.data.id);',
    ],
    desc: 'FR-WRG-02. FR-AUTH-03 (register oleh Ketua RT).',
  }),
  postmanItem({
    name: '04. Pencarian Warga Uji (harap 200)',
    method: 'GET',
    path: '/api/warga?search={{usernameWargaUji}}',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Tepat satu hasil", function () { pm.expect(b.data.length).to.eql(1); });',
    ],
  }),
  postmanItem({
    name: '05. Username Duplikat Ditolak (harap 409)',
    method: 'POST',
    path: '/api/warga',
    token: 'ketua',
    json: {
      nama: 'Duplikat',
      username: '{{usernameWargaUji}}',
      password: 'Warga123!',
      noHp: '081288888888',
      alamat: 'Blok Uji No. 10',
    },
    expect: 409,
  }),
  postmanItem({
    name: '06. Password < 8 Karakter Ditolak (harap 400)',
    method: 'POST',
    path: '/api/warga',
    token: 'ketua',
    json: {
      nama: 'Pendek',
      username: 'wargapendek',
      password: '1234567',
      noHp: '081277777777',
      alamat: 'Blok Uji No. 11',
    },
    expect: 400,
  }),
  postmanItem({
    name: '07. Ubah Warga Uji (harap 200)',
    method: 'PUT',
    path: '/api/warga/{{idWargaUji}}',
    token: 'ketua',
    json: { nama: 'Warga Uji Diperbarui' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Nama berubah", function () { pm.expect(b.data.nama).to.eql("Warga Uji Diperbarui"); });',
    ],
  }),
];

// --------------------------------------------------------------------------
// 03. JADWAL RONDA
// --------------------------------------------------------------------------
const jadwalItems = [
  postmanItem({
    name: '01. Buat Jadwal Ronda (harap 201)',
    method: 'POST',
    path: '/api/jadwal',
    token: 'ketua',
    raw: `{
  "tanggal": "{{tanggalUji}}",
  "shift": "shift_1",
  "pos": "Pos Utama",
  "peserta": [{{idWarga1}}, {{idWarga3}}]
}`,
    expect: 201,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("idJadwal", b.data.id);',
      'pm.test("Memuat dua peserta", function () { pm.expect(b.data.peserta.length).to.eql(2); });',
    ],
    desc: 'FR-JDW-01. Peserta dikirim sebagai array ID warga.',
  }),
  postmanItem({
    name: '02. Warga Bentrok Tanggal+Shift Ditolak (harap 409)',
    method: 'POST',
    path: '/api/jadwal',
    token: 'ketua',
    raw: `{
  "tanggal": "{{tanggalUji}}",
  "shift": "shift_1",
  "pos": "Pos Lain",
  "peserta": [{{idWarga1}}]
}`,
    expect: 409,
    desc: 'FR-JDW-04. Satu warga tidak boleh dua tugas pada tanggal+shift sama.',
  }),
  postmanItem({
    name: '03. Tanggal Lampau Ditolak (harap 400)',
    method: 'POST',
    path: '/api/jadwal',
    token: 'ketua',
    raw: `{
  "tanggal": "2020-01-01",
  "shift": "shift_2",
  "pos": "Pos Lama",
  "peserta": [{{idWarga4}}]
}`,
    expect: 400,
  }),
  postmanItem({
    name: '04. Warga Ditolak Membuat Jadwal (harap 403)',
    method: 'POST',
    path: '/api/jadwal',
    token: 'w1',
    raw: `{
  "tanggal": "{{tanggalUji}}",
  "shift": "shift_2",
  "pos": "Pos X",
  "peserta": [{{idWarga4}}]
}`,
    expect: 403,
  }),
  postmanItem({
    name: '05. Ketua RT Melihat Semua Jadwal (harap 200)',
    method: 'GET',
    path: '/api/jadwal',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Ada jadwal", function () { pm.expect(b.data.length >= 1).to.be.true; });',
    ],
  }),
  postmanItem({
    name: '06. Warga 01 Melihat Jadwal Miliknya (harap 200)',
    method: 'GET',
    path: '/api/jadwal',
    token: 'w1',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'var target = Number(pm.environment.get("idJadwal"));',
      'var ada = b.data.some(function (x) { return Number(x.id) === target; });',
      'pm.test("Jadwal ada di daftar saya", function () { pm.expect(ada).to.be.true; });',
    ],
  }),
  postmanItem({
    name: '07. Warga 02 Tidak Melihat Jadwal Tersebut (harap 200)',
    method: 'GET',
    path: '/api/jadwal',
    token: 'w2',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'var target = Number(pm.environment.get("idJadwal"));',
      'var ada = b.data.some(function (x) { return Number(x.id) === target; });',
      'pm.test("Jadwal tidak boleh muncul", function () { pm.expect(ada).to.be.false; });',
    ],
  }),
  postmanItem({
    name: '08. Peserta (Warga 03) Melihat Detail Jadwal (harap 200)',
    method: 'GET',
    path: '/api/jadwal/{{idJadwal}}',
    token: 'w3',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("ID sesuai", function () { pm.expect(Number(b.data.id)).to.eql(Number(pm.environment.get("idJadwal"))); });',
    ],
  }),
];

// --------------------------------------------------------------------------
// 04. KEHADIRAN
// --------------------------------------------------------------------------
const kehadiranItems = [
  postmanItem({
    name: '01. Catat Kehadiran Hadir (harap 201)',
    method: 'POST',
    path: '/api/kehadiran',
    token: 'ketua',
    raw: `{
  "jadwalId": {{idJadwal}},
  "userId": {{idWarga1}},
  "status": "hadir"
}`,
    expect: 201,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("idKehadiran", b.data.id);',
    ],
    desc: 'FR-ABS-01.',
  }),
  postmanItem({
    name: '02. Kehadiran Ganda Ditolak (harap 409)',
    method: 'POST',
    path: '/api/kehadiran',
    token: 'ketua',
    raw: `{
  "jadwalId": {{idJadwal}},
  "userId": {{idWarga1}},
  "status": "izin"
}`,
    expect: 409,
  }),
  postmanItem({
    name: '03. Kehadiran Non-Peserta Ditolak (harap 400)',
    method: 'POST',
    path: '/api/kehadiran',
    token: 'ketua',
    raw: `{
  "jadwalId": {{idJadwal}},
  "userId": {{idWarga4}},
  "status": "hadir"
}`,
    expect: 400,
  }),
  postmanItem({
    name: '04. Kehadiran per Jadwal (harap 200)',
    method: 'GET',
    path: '/api/kehadiran?jadwalId={{idJadwal}}',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'var w1 = b.data.filter(function (x) { return x.warga && x.warga.username === "warga01"; })[0];',
      'var w3 = b.data.filter(function (x) { return x.warga && x.warga.username === "warga03"; })[0];',
      'pm.test("Warga 01 hadir", function () { pm.expect(w1.status).to.eql("hadir"); });',
      'pm.test("Warga 03 belum tercatat", function () { pm.expect(w3).to.be.undefined; });',
    ],
  }),
  postmanItem({
    name: '05. Riwayat Kehadiran Warga 01 (harap 200)',
    method: 'GET',
    path: '/api/kehadiran',
    token: 'w1',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Satu riwayat", function () { pm.expect(b.data.length).to.eql(1); });',
    ],
  }),
  postmanItem({
    name: '06. Riwayat Warga 02 Masih Kosong (harap 200)',
    method: 'GET',
    path: '/api/kehadiran',
    token: 'w2',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Belum ada riwayat", function () { pm.expect(b.data.length).to.eql(0); });',
    ],
  }),
  postmanItem({
    name: '07. Warga Hanya Melihat Kehadiran Sendiri (harap 200)',
    method: 'GET',
    path: '/api/kehadiran',
    token: 'w1',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'var target = Number(pm.environment.get("idWarga1"));',
      'pm.test("Semua baris milik warga01", function () { pm.expect(b.data.every(function (x) { return Number(x.userId) === target; })).to.be.true; });',
    ],
  }),
];

// --------------------------------------------------------------------------
// 05. TUKAR GILIRAN
// --------------------------------------------------------------------------
const tukarItems = [
  postmanItem({
    name: '01. Daftar Warga Dasar untuk Pemilih Pengganti (harap 200)',
    method: 'GET',
    path: '/api/warga',
    token: 'w1',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'var nama = b.data.map(function (x) { return x.username; });',
      'pm.test("Warga 02 tersedia sebagai pilihan", function () { pm.expect(nama.indexOf("warga02") >= 0).to.be.true; });',
    ],
  }),
  postmanItem({
    name: '02. Warga 01 Mengajukan Tukar (harap 201)',
    method: 'POST',
    path: '/api/tukar-giliran',
    token: 'w1',
    raw: `{
  "jadwalId": {{idJadwal}},
  "penggantiId": {{idWarga2}},
  "alasan": "Ada acara keluarga"
}`,
    expect: 201,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("idTukar", b.data.id);',
      'pm.test("Status menunggu", function () { pm.expect(b.data.status).to.eql("menunggu"); });',
    ],
    desc: 'FR-TKG-01.',
  }),
  postmanItem({
    name: '03. Pengajuan Ganda Ditolak (harap 409)',
    method: 'POST',
    path: '/api/tukar-giliran',
    token: 'w1',
    raw: `{
  "jadwalId": {{idJadwal}},
  "penggantiId": {{idWarga2}},
  "alasan": "Pengajuan kedua"
}`,
    expect: 409,
  }),
  postmanItem({
    name: '04. Pengaju Memperbarui Pengajuan (harap 200)',
    method: 'PUT',
    path: '/api/tukar-giliran/{{idTukar}}',
    token: 'w1',
    json: { alasan: 'Acara keluarga di luar kota' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Alasan diperbarui", function () { pm.expect(b.data.alasan).to.eql("Acara keluarga di luar kota"); });',
    ],
  }),
  postmanItem({
    name: '05. Bukan Calon Pengganti Ditolak Menyetujui (harap 403)',
    method: 'PUT',
    path: '/api/tukar-giliran/{{idTukar}}/keputusan',
    token: 'w3',
    json: { keputusan: 'disetujui' },
    expect: 403,
    desc: 'SRS B.5 no. 21 + FR-TKG-05: keputusan ada di calon pengganti.',
  }),
  postmanItem({
    name: '06. Calon Pengganti Melihat Pengajuan Masuk (harap 200)',
    method: 'GET',
    path: '/api/tukar-giliran',
    token: 'w2',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'var target = Number(pm.environment.get("idTukar"));',
      'var ada = b.data.some(function (x) { return Number(x.id) === target; });',
      'pm.test("Pengajuan terlihat", function () { pm.expect(ada).to.be.true; });',
    ],
  }),
  postmanItem({
    name: '07. Calon Pengganti Menyetujui (harap 200)',
    method: 'PUT',
    path: '/api/tukar-giliran/{{idTukar}}/keputusan',
    token: 'w2',
    json: { keputusan: 'disetujui' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Status disetujui", function () { pm.expect(b.data.status).to.eql("disetujui"); });',
    ],
    desc: 'SRS B.5 no. 21 + FR-TKG-06. Pengganti menggantikan pengaju di jadwal.',
  }),
  postmanItem({
    name: '08. Peserta Jadwal Berganti ke Pengganti (harap 200)',
    method: 'GET',
    path: '/api/jadwal/{{idJadwal}}',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'var nama = b.data.peserta.map(function (x) { return x.username; });',
      'pm.test("Warga 02 masuk", function () { pm.expect(nama.indexOf("warga02") >= 0).to.be.true; });',
      'pm.test("Warga 01 keluar", function () { pm.expect(nama.indexOf("warga01") < 0).to.be.true; });',
    ],
  }),
  postmanItem({
    name: '09. Kehadiran Ikut Pindah ke Pengganti (harap 200)',
    method: 'GET',
    path: '/api/kehadiran?jadwalId={{idJadwal}}',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'var w2 = b.data.filter(function (x) { return x.warga && x.warga.username === "warga02"; })[0];',
      'pm.test("Warga 02 tercatat hadir", function () { pm.expect(w2.status).to.eql("hadir"); });',
    ],
  }),
  postmanItem({
    name: '10. Peserta Lain Mengajukan Tukar Baru (harap 201)',
    method: 'POST',
    path: '/api/tukar-giliran',
    token: 'w3',
    raw: `{
  "jadwalId": {{idJadwal}},
  "penggantiId": {{idWarga1}},
  "alasan": "Ingin menjajal pembatalan"
}`,
    expect: 201,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("idTukarBatal", b.data.id);',
    ],
  }),
  postmanItem({
    name: '11. Bukan Pengaju Ditolak Membatalkan (harap 403)',
    method: 'DELETE',
    path: '/api/tukar-giliran/{{idTukarBatal}}',
    token: 'w2',
    expect: 403,
  }),
  postmanItem({
    name: '12. Pengaju Membatalkan Pengajuan (harap 200)',
    method: 'DELETE',
    path: '/api/tukar-giliran/{{idTukarBatal}}',
    token: 'w3',
    expect: 200,
    desc: 'FR-TKG-04: pembatalan menghapus baris pengajuan selama menunggu.',
  }),
];

// --------------------------------------------------------------------------
// 06. CATATAN KEJADIAN
// --------------------------------------------------------------------------
const catatanItems = [
  postmanItem({
    name: '01. Warga Membuat Catatan Kejadian (harap 201)',
    method: 'POST',
    path: '/api/catatan',
    token: 'w2',
    json: {
      judul: 'Lampu pos mati',
      deskripsi: 'Lampu penerangan pos depan padam sejak pukul 22.00.',
      waktuKejadian: '{{tanggalUji}} 22:30:00',
      fotoNama: 'foto_001.jpg',
    },
    expect: 201,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("idCatatan", b.data.id);',
    ],
    desc: 'FR-CKJ-01. fotoNama hanya nama berkas, bukan path.',
  }),
  postmanItem({
    name: '02. Ketua RT Ditolak Membuat Catatan (harap 403)',
    method: 'POST',
    path: '/api/catatan',
    token: 'ketua',
    json: {
      judul: 'Tidak boleh',
      deskripsi: 'Ketua RT tidak membuat catatan.',
      waktuKejadian: '{{tanggalUji}} 23:00:00',
    },
    expect: 403,
  }),
  postmanItem({
    name: '03. Semua Pengguna Melihat Daftar Catatan (harap 200)',
    method: 'GET',
    path: '/api/catatan?search=Lampu',
    token: 'w3',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Tepat satu catatan", function () { pm.expect(b.data.length).to.eql(1); });',
      'pm.test("Bukan milik warga03", function () { pm.expect(b.data[0].isMine).to.be.false; });',
    ],
  }),
  postmanItem({
    name: '04. Bukan Pemilik Ditolak Mengubah (harap 403)',
    method: 'PUT',
    path: '/api/catatan/{{idCatatan}}',
    token: 'w3',
    json: { judul: 'Diubah orang lain' },
    expect: 403,
  }),
  postmanItem({
    name: '05. Pemilik Mengubah Catatan (harap 200)',
    method: 'PUT',
    path: '/api/catatan/{{idCatatan}}',
    token: 'w2',
    json: { deskripsi: 'Lampu padam dan sudah dilaporkan ke pengurus.' },
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Deskripsi berubah", function () { pm.expect(b.data.deskripsi.indexOf("Lampu padam") === 0).to.be.true; });',
    ],
  }),
  postmanItem({
    name: '06. Nama Berkas Foto Berbahaya Ditolak (harap 400)',
    method: 'PUT',
    path: '/api/catatan/{{idCatatan}}',
    token: 'w2',
    json: { fotoNama: '../../etc/passwd' },
    expect: 400,
    desc: 'FR-CKJ-06: cegah path traversal pada nama foto.',
  }),
];

// --------------------------------------------------------------------------
// 07. REKAP & EKSPOR
// --------------------------------------------------------------------------
const rekapItems = [
  postmanItem({
    name: '01. Rekap Periode (harap 200)',
    method: 'GET',
    path: '/api/rekap?periode={{periodeUji}}',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'var r = b.data.ringkasan;',
      'pm.test("Total tugas 2", function () { pm.expect(r.totalTugas).to.eql(2); });',
      'pm.test("Hadir 1", function () { pm.expect(r.hadir).to.eql(1); });',
      'pm.test("Belum dicatat 1", function () { pm.expect(r.belumDicatat).to.eql(1); });',
    ],
    desc: 'FR-REK-01..03.',
  }),
  postmanItem({
    name: '02. Periode Kosong Ditandai Kosong (harap 200)',
    method: 'GET',
    path: '/api/rekap?periode=2030-01',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Ringkasan kosong", function () { pm.expect(b.data.ringkasan.kosong).to.be.true; });',
      'pm.test("Total tugas nol", function () { pm.expect(b.data.ringkasan.totalTugas).to.eql(0); });',
    ],
  }),
  postmanItem({
    name: '03. Warga Ditolak Mengakses Rekap (harap 403)',
    method: 'GET',
    path: '/api/rekap?periode={{periodeUji}}',
    token: 'w1',
    expect: 403,
  }),
  postmanItem({
    name: '04. Ekspor CSV (harap 200)',
    method: 'GET',
    path: '/api/rekap?periode={{periodeUji}}&format=csv',
    token: 'ketua',
    expect: 200,
    script: [
      'var t = pm.response.text();',
      'var ct = String(pm.response.headers.get("Content-Type") || "");',
      'pm.test("Content-Type CSV", function () { pm.expect(ct.indexOf("text/csv") >= 0).to.be.true; });',
      'pm.test("Header CSV", function () { pm.expect(t.indexOf("Nama,Username,Total Tugas") >= 0).to.be.true; });',
      'pm.test("Memuat warga02", function () { pm.expect(t.indexOf("warga02") >= 0).to.be.true; });',
      'pm.test("Baris TOTAL", function () { pm.expect(t.indexOf("TOTAL") >= 0).to.be.true; });',
    ],
    desc: 'FR-REK-05. API hanya mengirim isi CSV; app menyimpan berkas lokal.',
  }),
  postmanItem({
    name: '05. Periode Kosong Tidak Membuat Berkas (harap 404)',
    method: 'GET',
    path: '/api/rekap?periode=2030-01&format=csv',
    token: 'ketua',
    expect: 404,
    script: [
      'var b = pm.response.json();',
      'pm.test("Pesan menyebut tidak dibuat", function () { pm.expect(String(b.message).indexOf("tidak dibuat") >= 0).to.be.true; });',
    ],
    desc: 'FR-REK-08.',
  }),
];

// --------------------------------------------------------------------------
// 08. ATURAN HAPUS
// --------------------------------------------------------------------------
const aturanHapusItems = [
  postmanItem({
    name: '01. Buat Warga Pengganti Uji (harap 201)',
    method: 'POST',
    path: '/api/warga',
    token: 'ketua',
    json: {
      nama: 'Pengganti Uji',
      username: '{{usernamePengganti}}',
      password: 'Warga123!',
      noHp: '081266666666',
      alamat: 'Blok Uji No. 12',
    },
    expect: 201,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("idPengganti", b.data.id);',
    ],
    desc: 'Gunakan database hasil seed ulang agar username belum terpakai.',
  }),
  postmanItem({
    name: '02. Buat Jadwal untuk Uji Nonaktif (harap 201)',
    method: 'POST',
    path: '/api/jadwal',
    token: 'ketua',
    raw: `{
  "tanggal": "{{tanggalGanti}}",
  "shift": "shift_1",
  "pos": "Pos Uji",
  "peserta": [{{idWarga1}}]
}`,
    expect: 201,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("idJadwalPengganti", b.data.id);',
    ],
  }),
  postmanItem({
    name: '03. Ajukan Tukar ke Pengganti Uji (harap 201)',
    method: 'POST',
    path: '/api/tukar-giliran',
    token: 'w1',
    raw: `{
  "jadwalId": {{idJadwalPengganti}},
  "penggantiId": {{idPengganti}},
  "alasan": "Uji nonaktif pengganti"
}`,
    expect: 201,
    script: [
      'var b = pm.response.json();',
      'pm.environment.set("idTukarPengganti", b.data.id);',
    ],
  }),
  postmanItem({
    name: '04. Warga dengan Riwayat Tukar Dinonaktifkan (harap 200, mode soft)',
    method: 'DELETE',
    path: '/api/warga/{{idPengganti}}',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Mode soft", function () { pm.expect(b.data.mode).to.eql("soft"); });',
    ],
    desc: 'FR-WRG-05: warga dengan riwayat tidak dihapus permanen.',
  }),
  postmanItem({
    name: '05. Pengajuan Menunggu Otomatis Ditolak (harap 200)',
    method: 'GET',
    path: '/api/tukar-giliran?status=ditolak',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'var target = Number(pm.environment.get("idTukarPengganti"));',
      'var row = b.data.filter(function (x) { return Number(x.id) === target; })[0];',
      'pm.test("Pengajuan ada", function () { pm.expect(!!row).to.be.true; });',
      'pm.test("Status ditolak", function () { pm.expect(row.status).to.eql("ditolak"); });',
    ],
  }),
  postmanItem({
    name: '06. Hapus Jadwal Uji Pengganti (harap 200)',
    method: 'DELETE',
    path: '/api/jadwal/{{idJadwalPengganti}}',
    token: 'ketua',
    expect: 200,
  }),
  postmanItem({
    name: '07. Warga dengan Jadwal Mendatang Tidak Boleh Dihapus (harap 409)',
    method: 'DELETE',
    path: '/api/warga/{{idWarga3}}',
    token: 'ketua',
    expect: 409,
  }),
  postmanItem({
    name: '08. Hapus Jadwal Utama (harap 200)',
    method: 'DELETE',
    path: '/api/jadwal/{{idJadwal}}',
    token: 'ketua',
    expect: 200,
  }),
  postmanItem({
    name: '09. Jadwal Terhapus (harap 404)',
    method: 'GET',
    path: '/api/jadwal/{{idJadwal}}',
    token: 'ketua',
    expect: 404,
  }),
  postmanItem({
    name: '10. Kehadiran Ikut Terhapus (harap 200, kosong)',
    method: 'GET',
    path: '/api/kehadiran',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Tidak ada kehadiran tersisa", function () { pm.expect(b.data.length).to.eql(0); });',
    ],
  }),
  postmanItem({
    name: '11. Warga Tanpa Riwayat Dihapus Permanen (harap 200, mode hard)',
    method: 'DELETE',
    path: '/api/warga/{{idWargaUji}}',
    token: 'ketua',
    expect: 200,
    script: [
      'var b = pm.response.json();',
      'pm.test("Mode hard", function () { pm.expect(b.data.mode).to.eql("hard"); });',
    ],
  }),
  postmanItem({
    name: '12. Pemilik Menghapus Catatan (harap 200)',
    method: 'DELETE',
    path: '/api/catatan/{{idCatatan}}',
    token: 'w2',
    expect: 200,
  }),
];

// --------------------------------------------------------------------------
// 09. LAIN-LAIN
// --------------------------------------------------------------------------
const lainItems = [
  postmanItem({
    name: '01. Endpoint Tidak Dikenal (harap 404)',
    method: 'GET',
    path: '/api/tidak-ada',
    token: 'ketua',
    expect: 404,
  }),
  postmanItem({
    name: '02. Logout Warga 03 (harap 200)',
    method: 'POST',
    path: '/api/auth/logout',
    json: { refreshToken: '{{refreshWarga3}}' },
    expect: 200,
    desc: 'FR-AUTH-06: logout mencabut refresh token di server.',
  }),
  postmanItem({
    name: '03. Refresh Token Setelah Logout Ditolak (harap 401)',
    method: 'POST',
    path: '/api/auth/refresh',
    json: { refreshToken: '{{refreshWarga3}}' },
    expect: 401,
  }),
  postmanItem({
    name: '04. Access Token Setelah Logout Ditolak (harap 401)',
    method: 'GET',
    path: '/api/jadwal',
    token: 'w3',
    expect: 401,
    desc: 'Logout langsung mengakhiri sesi, access token lama tidak dapat dipakai.',
  }),
];

const collection = {
  info: {
    _postman_id: randomUUID(),
    name: 'SiagaRonda API',
    description:
      'Koleksi pengujian end-to-end API SiagaRonda (60+ skenario SRS).\n\n' +
      'Prasyarat: MySQL aktif, jalankan `npm run db:setup` (seed ulang), lalu `npm start`.\n' +
      'Impor juga environment `SiagaRonda.postman_environment.json`, lalu jalankan folder 01 s.d. 09 secara berurutan.\n' +
      'Di Postman gunakan Collection Runner; token dan ID akan terisi otomatis.\n' +
      'Di Thunder Client, impor kedua berkas JSON ini (mendukung format Postman).',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  item: [
    folder('01. Auth', authItems),
    folder('02. Warga', wargaItems),
    folder('03. Jadwal Ronda', jadwalItems),
    folder('04. Kehadiran', kehadiranItems),
    folder('05. Tukar Giliran', tukarItems),
    folder('06. Catatan Kejadian', catatanItems),
    folder('07. Rekap & Ekspor', rekapItems),
    folder('08. Aturan Hapus', aturanHapusItems),
    folder('09. Lain-lain', lainItems),
  ],
};

const environment = {
  id: randomUUID(),
  name: 'SiagaRonda Lokal',
  values: [
    { key: 'baseUrl', value: 'http://localhost:3000', type: 'default', enabled: true },
    { key: 'tanggalUji', value: '2027-06-15', type: 'default', enabled: true },
    { key: 'periodeUji', value: '2027-06', type: 'default', enabled: true },
    { key: 'tanggalGanti', value: '2027-06-18', type: 'default', enabled: true },
    { key: 'usernamePengganti', value: 'penggantiuji', type: 'default', enabled: true },
    { key: 'usernameWargaUji', value: 'wargauji', type: 'default', enabled: true },
    { key: 'tokenKetua', value: '', type: 'default', enabled: true },
    { key: 'tokenWarga1', value: '', type: 'default', enabled: true },
    { key: 'tokenWarga2', value: '', type: 'default', enabled: true },
    { key: 'tokenWarga3', value: '', type: 'default', enabled: true },
    { key: 'tokenWarga3Lama', value: '', type: 'default', enabled: true },
    { key: 'refreshKetua', value: '', type: 'default', enabled: true },
    { key: 'refreshWarga1', value: '', type: 'default', enabled: true },
    { key: 'refreshWarga2', value: '', type: 'default', enabled: true },
    { key: 'refreshWarga3', value: '', type: 'default', enabled: true },
    { key: 'refreshWarga3Lama', value: '', type: 'default', enabled: true },
    { key: 'idWarga1', value: '2', type: 'default', enabled: true },
    { key: 'idWarga2', value: '3', type: 'default', enabled: true },
    { key: 'idWarga3', value: '4', type: 'default', enabled: true },
    { key: 'idWarga4', value: '5', type: 'default', enabled: true },
    { key: 'idWargaUji', value: '', type: 'default', enabled: true },
    { key: 'idKehadiran', value: '', type: 'default', enabled: true },
    { key: 'idJadwal', value: '', type: 'default', enabled: true },
    { key: 'idTukar', value: '', type: 'default', enabled: true },
    { key: 'idTukarBatal', value: '', type: 'default', enabled: true },
    { key: 'idCatatan', value: '', type: 'default', enabled: true },
    { key: 'idPengganti', value: '', type: 'default', enabled: true },
    { key: 'idJadwalPengganti', value: '', type: 'default', enabled: true },
    { key: 'idTukarPengganti', value: '', type: 'default', enabled: true },
  ],
  _postman_variable_scope: 'environment',
  _postman_exported_at: new Date().toISOString(),
  _postman_exported_using: 'Postman/10.24.0',
};

const collectionPath = path.join(OUT_DIR, 'SiagaRonda.postman_collection.json');
const environmentPath = path.join(OUT_DIR, 'SiagaRonda.postman_environment.json');

fs.writeFileSync(collectionPath, JSON.stringify(collection, null, 2) + '\n', 'utf8');
fs.writeFileSync(environmentPath, JSON.stringify(environment, null, 2) + '\n', 'utf8');

const count = collection.item.reduce((total, f) => total + f.item.length, 0);
console.log('Koleksi :', collectionPath);
console.log('Environment:', environmentPath);
console.log('Folder  :', collection.item.length);
console.log('Request :', count);
