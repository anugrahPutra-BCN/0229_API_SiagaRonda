-- ============================================================
-- SiagaRonda — Skema Database MySQL 8
-- Nama tabel dan kolom mengikuti kamus data SRS B.4.1:
--   users, jadwal_ronda, kehadiran, tukar_giliran,
--   catatan_kejadian
--
-- Kolom tambahan di luar kamus SRS, masing-masing karena
-- diwajibkan FR pada bagian lain SRS:
--   jadwal_ronda.pos            FR-JDW-01 (jadwal berisi pos)
--   jadwal_ronda.peserta_ids    FR-JDW-01/03 + FR-TKG-06
--                               (penugasan warga; kamus tidak
--                               memuat kolom penghubung)
--   users.refresh_token_*       FR-AUTH-05/06 (rotasi &
--                               pencabutan refresh token)
--   users.session_version       NFR-SEC-07 (token sesi lama
--                               langsung ditolak)
--
-- PERINGATAN: skrip ini mengosongkan kelima tabel lalu
-- membuatnya ulang. Jalankan `npm run db:setup` untuk
-- inisialisasi.
-- ============================================================

CREATE DATABASE IF NOT EXISTS siagaronda
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE siagaronda;

SET NAMES utf8mb4;
SET time_zone = '+07:00';

SET FOREIGN_KEY_CHECKS = 0;
-- Tabel versi desain sebelumnya (bila ada) dibersihkan agar
-- migrasi ke skema SRS berjalan mulus.
DROP TABLE IF EXISTS kehadiran;
DROP TABLE IF EXISTS tukar_giliran;
DROP TABLE IF EXISTS catatan_kejadian;
DROP TABLE IF EXISTS jadwal_peserta;
DROP TABLE IF EXISTS refresh_tokens;
DROP TABLE IF EXISTS jadwal_warga;
DROP TABLE IF EXISTS jadwal_ronda;
DROP TABLE IF EXISTS users;
SET FOREIGN_KEY_CHECKS = 1;

-- ------------------------------------------------------------
-- 1. users — Ketua RT dan Warga (SRS B.4.1.1)
-- Kolom refresh_token_* dan session_version adalah kolom
-- teknis sesi (FR-AUTH-05/06, NFR-SEC-07), bukan data SRS.
-- ------------------------------------------------------------
CREATE TABLE users (
  id_user                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  nama                       VARCHAR(100)    NOT NULL,
  username                   VARCHAR(50)     NOT NULL,
  password_hash              VARCHAR(255)    NOT NULL,
  no_hp                      VARCHAR(20)     NOT NULL,
  alamat_blok                VARCHAR(150)    NOT NULL,
  role                       ENUM('ketua_rt', 'warga') NOT NULL DEFAULT 'warga',
  aktif                      BOOLEAN         NOT NULL DEFAULT TRUE,
  refresh_token_hash         CHAR(64)        NULL,
  refresh_token_expires_at   DATETIME        NULL,
  session_version            INT UNSIGNED    NOT NULL DEFAULT 0,
  created_at                 DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                 DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_user),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_refresh_hash (refresh_token_hash),
  KEY idx_users_role (role),
  KEY idx_users_aktif (aktif)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 2. jadwal_ronda (SRS B.4.1.2)
-- `pos` dan `peserta_ids` diwajibkan FR-JDW-01 meskipun tidak
-- tercantum pada kamus data. peserta_ids berisi array ID
-- warga, mis. [2, 4]; anti-bentrok tanggal + shift dijaga di
-- service layer (FR-JDW-08).
-- Nilai enum adalah bentuk mesin dari label SRS:
-- shift_1 = "Shift 1", shift_2 = "Shift 2",
-- terjadwal = "Terjadwal", selesai, dibatalkan.
-- ------------------------------------------------------------
CREATE TABLE jadwal_ronda (
  id_jadwal    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tanggal      DATE            NOT NULL,
  shift        ENUM('shift_1', 'shift_2') NOT NULL,
  pos          VARCHAR(100)    NOT NULL,
  peserta_ids  JSON            NOT NULL,
  status       ENUM('terjadwal', 'selesai', 'dibatalkan') NOT NULL DEFAULT 'terjadwal',
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_jadwal),
  KEY idx_jadwal_tanggal_shift (tanggal, shift),
  KEY idx_jadwal_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 3. kehadiran (SRS B.4.1.3)
-- Nilai status_kehadiran adalah bentuk mesin dari label SRS:
-- hadir = "Hadir", izin, sakit, tidak_hadir = "Tidak Hadir".
-- ------------------------------------------------------------
CREATE TABLE kehadiran (
  id_kehadiran      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_jadwal         BIGINT UNSIGNED NOT NULL,
  id_user           BIGINT UNSIGNED NOT NULL,
  status_kehadiran  ENUM('hadir', 'izin', 'sakit', 'tidak_hadir') NOT NULL,
  waktu_pencatatan  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_kehadiran),
  UNIQUE KEY uq_kehadiran_jadwal_user (id_jadwal, id_user),
  KEY idx_kehadiran_user (id_user),
  KEY idx_kehadiran_status (status_kehadiran),
  CONSTRAINT fk_kehadiran_jadwal
    FOREIGN KEY (id_jadwal) REFERENCES jadwal_ronda (id_jadwal)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_kehadiran_user
    FOREIGN KEY (id_user) REFERENCES users (id_user)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 4. tukar_giliran (SRS B.4.1.4)
-- Persetujuan/penolakan dilakukan calon pengganti
-- (FR-TKG-05/08, endpoint B.5 no. 21).
-- Nilai status_pengajuan: menunggu = "Menunggu Persetujuan",
-- disetujui = "Disetujui", ditolak = "Ditolak".
-- ------------------------------------------------------------
CREATE TABLE tukar_giliran (
  id_tukar          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_jadwal         BIGINT UNSIGNED NOT NULL,
  id_pengaju        BIGINT UNSIGNED NOT NULL,
  id_pengganti      BIGINT UNSIGNED NOT NULL,
  alasan            TEXT            NOT NULL,
  status_pengajuan  ENUM('menunggu', 'disetujui', 'ditolak') NOT NULL DEFAULT 'menunggu',
  created_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_tukar),
  KEY idx_tukar_jadwal (id_jadwal),
  KEY idx_tukar_pengaju (id_pengaju),
  KEY idx_tukar_pengganti (id_pengganti),
  KEY idx_tukar_status (status_pengajuan),
  CONSTRAINT fk_tukar_jadwal
    FOREIGN KEY (id_jadwal) REFERENCES jadwal_ronda (id_jadwal)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_tukar_pengaju
    FOREIGN KEY (id_pengaju) REFERENCES users (id_user)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_tukar_pengganti
    FOREIGN KEY (id_pengganti) REFERENCES users (id_user)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 5. catatan_kejadian (SRS B.4.1.5)
-- Foto hanya di storage lokal perangkat (FR-CKJ-07);
-- database menyimpan nama berkasnya saja.
-- ------------------------------------------------------------
CREATE TABLE catatan_kejadian (
  id_catatan      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_user         BIGINT UNSIGNED NOT NULL,
  judul           VARCHAR(150)    NOT NULL,
  deskripsi       TEXT            NOT NULL,
  waktu_kejadian  DATETIME        NOT NULL,
  nama_file_foto  VARCHAR(255)    NULL,
  created_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_catatan),
  KEY idx_catatan_user (id_user),
  KEY idx_catatan_waktu (waktu_kejadian),
  CONSTRAINT fk_catatan_user
    FOREIGN KEY (id_user) REFERENCES users (id_user)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
