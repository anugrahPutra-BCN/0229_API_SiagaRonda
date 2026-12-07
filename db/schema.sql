-- ============================================================
-- SiagaRonda — Skema Database MySQL 8
-- Lima entitas utama: users, jadwal_ronda, kehadiran,
-- tukar_giliran, catatan_kejadian
-- Pendukung: jadwal_peserta, refresh_tokens
-- ============================================================

CREATE DATABASE IF NOT EXISTS siagaronda
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE siagaronda;

SET NAMES utf8mb4;
SET time_zone = '+07:00';

-- ------------------------------------------------------------
-- 1. users — Ketua RT dan Warga
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  nama          VARCHAR(100)    NOT NULL,
  username      VARCHAR(50)     NOT NULL,
  password_hash VARCHAR(255)    NOT NULL,
  no_hp         VARCHAR(20)     NOT NULL,
  alamat        VARCHAR(255)    NOT NULL,
  role          ENUM('ketua_rt', 'warga') NOT NULL DEFAULT 'warga',
  is_active     TINYINT(1)      NOT NULL DEFAULT 1,
  deleted_at    DATETIME        NULL,
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  KEY idx_users_role (role),
  KEY idx_users_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 2. jadwal_ronda
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS jadwal_ronda (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tanggal    DATE            NOT NULL,
  shift      ENUM('shift_1', 'shift_2') NOT NULL,
  pos        VARCHAR(100)    NOT NULL,
  status     ENUM('terjadwal', 'selesai', 'dibatalkan') NOT NULL DEFAULT 'terjadwal',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_jadwal_tanggal_shift (tanggal, shift),
  KEY idx_jadwal_status (status),
  KEY idx_jadwal_created_by (created_by),
  CONSTRAINT fk_jadwal_created_by
    FOREIGN KEY (created_by) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 3. jadwal_peserta — relasi banyak-ke-banyak jadwal ↔ warga
-- tanggal & shift disalin agar UNIQUE dapat mencegah bentrok
-- lintas jadwal. Service wajib menjaga konsistensinya.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS jadwal_peserta (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  jadwal_id  BIGINT UNSIGNED NOT NULL,
  user_id    BIGINT UNSIGNED NOT NULL,
  tanggal    DATE            NOT NULL,
  shift      ENUM('shift_1', 'shift_2') NOT NULL,
  created_at DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_peserta_jadwal_user (jadwal_id, user_id),
  UNIQUE KEY uq_peserta_slot (user_id, tanggal, shift),
  KEY idx_peserta_user (user_id),
  CONSTRAINT fk_peserta_jadwal
    FOREIGN KEY (jadwal_id) REFERENCES jadwal_ronda (id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_peserta_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 4. kehadiran
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kehadiran (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  jadwal_id    BIGINT UNSIGNED NOT NULL,
  user_id      BIGINT UNSIGNED NOT NULL,
  status       ENUM('hadir', 'izin', 'sakit', 'tidak_hadir') NOT NULL,
  catatan      VARCHAR(255)    NULL,
  dicatat_oleh BIGINT UNSIGNED NOT NULL,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_kehadiran_jadwal_user (jadwal_id, user_id),
  KEY idx_kehadiran_user (user_id),
  KEY idx_kehadiran_status (status),
  KEY idx_kehadiran_dicatat_oleh (dicatat_oleh),
  CONSTRAINT fk_kehadiran_jadwal
    FOREIGN KEY (jadwal_id) REFERENCES jadwal_ronda (id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_kehadiran_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_kehadiran_dicatat_oleh
    FOREIGN KEY (dicatat_oleh) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 5. tukar_giliran
-- Persetujuan/penolakan dilakukan calon pengganti (FR-TKG-05).
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tukar_giliran (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  jadwal_id       BIGINT UNSIGNED NOT NULL,
  pengaju_id      BIGINT UNSIGNED NOT NULL,
  pengganti_id    BIGINT UNSIGNED NOT NULL,
  alasan          TEXT            NOT NULL,
  status          ENUM('menunggu', 'disetujui', 'ditolak') NOT NULL DEFAULT 'menunggu',
  diputuskan_oleh BIGINT UNSIGNED NULL,
  diputuskan_at   DATETIME        NULL,
  created_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_tukar_jadwal (jadwal_id),
  KEY idx_tukar_pengaju (pengaju_id),
  KEY idx_tukar_pengganti (pengganti_id),
  KEY idx_tukar_status (status),
  CONSTRAINT fk_tukar_jadwal
    FOREIGN KEY (jadwal_id) REFERENCES jadwal_ronda (id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_tukar_pengaju
    FOREIGN KEY (pengaju_id) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_tukar_pengganti
    FOREIGN KEY (pengganti_id) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_tukar_diputuskan_oleh
    FOREIGN KEY (diputuskan_oleh) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 6. catatan_kejadian
-- Foto hanya di storage lokal perangkat; database menyimpan
-- nama berkasnya saja.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS catatan_kejadian (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        BIGINT UNSIGNED NOT NULL,
  judul          VARCHAR(150)    NOT NULL,
  deskripsi      TEXT            NOT NULL,
  waktu_kejadian DATETIME        NOT NULL,
  foto_nama      VARCHAR(255)    NULL,
  created_at     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_catatan_user (user_id),
  KEY idx_catatan_waktu (waktu_kejadian),
  CONSTRAINT fk_catatan_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 7. refresh_tokens — mendukung logout yang mencabut token
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64)        NOT NULL,
  expires_at DATETIME        NOT NULL,
  revoked_at DATETIME        NULL,
  created_at DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_refresh_token_hash (token_hash),
  KEY idx_refresh_user (user_id),
  KEY idx_refresh_expires (expires_at),
  CONSTRAINT fk_refresh_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
