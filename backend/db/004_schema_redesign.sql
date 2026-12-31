-- Forward-only SQL patch (MIG-03: schema redesign; EF Core migrations replace this folder once `dotnet ef` can run, see ADR 0008).
-- Applied by scripts/reset-db.sh for local scratch databases; apply it by hand to any other database BEFORE deploying the API.
-- MariaDB 10.11 only (ADD … IF NOT EXISTS, CHECK constraints, REGEXP_SUBSTR). Safe to run twice: every step is conditional or a no-op the second time.
--
-- This is the EXPAND half of expand/contract. It adds the new structures and backfills them from the legacy columns, and it
-- never drops or rewrites a legacy column, so `server/index.php` (localhost only, frozen) still starts. The .NET API stops reading the
-- legacy company columns of `users`, `jobs.employer_id` and the base64 columns; MIG-08 (decommission PHP) drops them in a contract patch.
--
--   1. schema_migrations     which patch ran (bookkeeping only; 001–003 predate it)
--   2. categories            duplicates merged (BUG-13); jobs and users.industry follow the surviving row
--   3. employers + jobs.company_id   the company profile leaves `users` (NEW-13, MIG-03)
--   4. jobs                  structured salary (EDGE salary), safe status default (NEW-44), soft delete (NEW-31)
--   5. users                 soft delete, e-mail verification stamp
--   6. applications          status as a CHECK-constrained VARCHAR (adds interview/hired/withdrawn, NEW-114a), CV snapshot link (NEW-20)
--   7. stored_files          metadata of uploaded files; the bytes live in file storage, not in rows (SEC-12, SEC-28, NEW-46)
--   8. refresh_tokens, email_verifications   tables for the auth flows that need them (hashed, single use / rotating)
--   9. indexes               BUG-41, NEW-102, NEW-108
--  10. UTC                   every `current_timestamp()` default becomes `utc_timestamp()` (NEW-32, BUG-16)
--
-- Already in place from earlier patches, so nothing to do here: `password_resets` (002) is the hashed single-use password-reset
-- token table, `contact_messages` (001) stores the contact form, `admin_audit_log` (003) is the audit log.
--
-- Legacy rows keep the time they were written with (server-local time under PHP). Only rows written after this patch are UTC; the
-- one-off data import (MIG-04) is where legacy rows are converted, because only the import knows the time zone of its source dump.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 0. One collation (NEW-144). A database built from the older seed has general_ci tables; the steps below compare their text with
-- unicode_ci values, so bring the seed tables to the one collation first. A no-op when they already are.
ALTER TABLE `users` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `otp_tokens` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `categories` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `jobs` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `applications` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `saved_jobs` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `site_ratings` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `talent_pool` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 1. Bookkeeping ------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `schema_migrations` (
  `version` varchar(20) NOT NULL,
  `description` varchar(200) NOT NULL,
  `applied_at` datetime NOT NULL DEFAULT (utc_timestamp()),
  PRIMARY KEY (`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Categories: merge the English duplicates into the Vietnamese rows (BUG-13) ------------------------------------------
-- Matching is by NAME, never by id, so the result does not depend on how the table was seeded. A duplicate is only removed when
-- the row it merges into exists. `Government` has no Vietnamese twin and stays.
CREATE TEMPORARY TABLE `category_merge` (`dup` varchar(100) NOT NULL, `keep` varchar(100) NOT NULL) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO `category_merge` (`dup`, `keep`) VALUES
  ('IT & Software', 'Công nghệ thông tin'),
  ('Marketing', 'Marketing / PR'),
  ('Finance', 'Tài chính / Kế toán'),
  ('Healthcare', 'Y tế / Sức khoẻ');

UPDATE `jobs` j
  JOIN `categories` d ON d.`id` = j.`category_id`
  JOIN `category_merge` m ON m.`dup` = d.`name` COLLATE utf8mb4_unicode_ci
  JOIN `categories` k ON k.`name` = m.`keep` COLLATE utf8mb4_unicode_ci
  SET j.`category_id` = k.`id`;

-- users.industry is free text that was typed from the same lists, so it follows the merge (only where the surviving row exists).
UPDATE `users` u
  JOIN `category_merge` m ON m.`dup` = u.`industry` COLLATE utf8mb4_unicode_ci
  JOIN `categories` k ON k.`name` = m.`keep` COLLATE utf8mb4_unicode_ci
  SET u.`industry` = m.`keep`;

DELETE d FROM `categories` d
  JOIN `category_merge` m ON m.`dup` = d.`name` COLLATE utf8mb4_unicode_ci
  JOIN `categories` k ON k.`name` = m.`keep` COLLATE utf8mb4_unicode_ci;
DROP TEMPORARY TABLE `category_merge`;

-- 3. Stored files (created before the tables that point at it) ---------------------------------------------------------------
-- Metadata only. `storage_key` is chosen by the server (random, never derived from the uploaded name), `original_name` is kept for the
-- download header after sanitising, `sha256` lets a duplicate upload be detected. `deleted_at` hides a file before a purge job removes it.
CREATE TABLE IF NOT EXISTS `stored_files` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `owner_user_id` int(11) DEFAULT NULL,
  `kind` varchar(20) NOT NULL,
  `storage_key` varchar(120) NOT NULL,
  `original_name` varchar(255) NOT NULL,
  `content_type` varchar(100) NOT NULL,
  `size_bytes` bigint(20) unsigned NOT NULL,
  `sha256` char(64) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_stored_files_key` (`storage_key`),
  KEY `idx_stored_files_owner` (`owner_user_id`, `kind`, `id`),
  CONSTRAINT `chk_stored_files_kind` CHECK (`kind` IN ('cv', 'avatar', 'company_logo')),
  CONSTRAINT `fk_stored_files_owner` FOREIGN KEY (`owner_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Users: soft delete, verified e-mail, links to their current CV / avatar file ---------------------------------------------
-- `cv_data`, `cv_name` and `avatar` stay until the contract patch; the API reads CVs from `cv_file_id` once file storage is wired (MIG-03 part 2).
ALTER TABLE `users`
  ADD COLUMN IF NOT EXISTS `email_verified_at` datetime DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS `deleted_at` datetime DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS `avatar_file_id` int(11) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS `cv_file_id` int(11) DEFAULT NULL,
  ADD CONSTRAINT `fk_users_avatar_file` FOREIGN KEY IF NOT EXISTS (`avatar_file_id`) REFERENCES `stored_files` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_users_cv_file` FOREIGN KEY IF NOT EXISTS (`cv_file_id`) REFERENCES `stored_files` (`id`) ON DELETE SET NULL;

-- 5. Employers: the company profile as its own table ----------------------------------------------------------------------------
-- One row per employer account today (`user_id` is UNIQUE); the table is separate so a company can later have several users.
-- `name` is NULL until the employer has named the company (registration allowed it to be skipped, NEW-53).
CREATE TABLE IF NOT EXISTS `employers` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `user_id` int(11) NOT NULL,
  `name` varchar(200) DEFAULT NULL,
  `industry` varchar(100) DEFAULT NULL,
  `website` varchar(255) DEFAULT NULL,
  `company_size` varchar(50) DEFAULT NULL,
  `address` varchar(200) DEFAULT NULL,
  `phone` varchar(20) DEFAULT NULL,
  `description` text DEFAULT NULL,
  `logo_file_id` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
  `updated_at` datetime NOT NULL DEFAULT (utc_timestamp()),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_employers_user` (`user_id`),
  KEY `idx_employers_name` (`name`),
  CONSTRAINT `fk_employers_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_employers_logo` FOREIGN KEY (`logo_file_id`) REFERENCES `stored_files` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Guarded: patch 010 drops users.company, and every deploy runs every patch again.
DELIMITER $$
BEGIN NOT ATOMIC
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'company') THEN
    INSERT INTO `employers` (`user_id`, `name`, `industry`, `website`, `company_size`, `address`, `phone`, `description`, `created_at`)
      SELECT u.`id`, u.`company`, u.`industry`, u.`website`, u.`company_size`, u.`address`, u.`phone`, u.`bio`, COALESCE(u.`created_at`, utc_timestamp())
      FROM `users` u
      WHERE u.`role` = 'employer' AND NOT EXISTS (SELECT 1 FROM `employers` e WHERE e.`user_id` = u.`id`);
  END IF;
END$$
DELIMITER ;

-- 6. Jobs ---------------------------------------------------------------------------------------------------------------------------
--   company_id          ownership of a posting moves from the user (`employer_id`) to the company row
--   salary_*            structured salary; the free-text `salary` stays as the display string. Amounts are whole units of `salary_currency`
--                       (VND: 15 triệu = 15000000). NULL min/max with salary_negotiable = 0 means "not stated or not understood".
--   deleted_at          soft delete: applications and saved rows of a deleted posting are kept (NEW-31)
--   status default      `pending`: a posting inserted without a status must not skip moderation (NEW-44)
ALTER TABLE `jobs`
  ADD COLUMN IF NOT EXISTS `company_id` int(11) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS `salary_min` bigint(20) unsigned DEFAULT NULL AFTER `salary`,
  ADD COLUMN IF NOT EXISTS `salary_max` bigint(20) unsigned DEFAULT NULL AFTER `salary_min`,
  ADD COLUMN IF NOT EXISTS `salary_currency` char(3) NOT NULL DEFAULT 'VND' AFTER `salary_max`,
  ADD COLUMN IF NOT EXISTS `salary_negotiable` tinyint(1) NOT NULL DEFAULT 0 AFTER `salary_currency`,
  ADD COLUMN IF NOT EXISTS `deleted_at` datetime DEFAULT NULL,
  MODIFY COLUMN `status` enum('pending','active','closed','rejected') NOT NULL DEFAULT 'pending',
  ADD CONSTRAINT `fk_jobs_company` FOREIGN KEY IF NOT EXISTS (`company_id`) REFERENCES `employers` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT IF NOT EXISTS `chk_jobs_salary_range` CHECK (`salary_min` IS NULL OR `salary_max` IS NULL OR `salary_min` <= `salary_max`),
  ADD CONSTRAINT IF NOT EXISTS `chk_jobs_salary_currency` CHECK (`salary_currency` IN ('VND', 'USD'));

-- Guarded: patch 010 drops jobs.employer_id, and every deploy runs every patch again.
DELIMITER $$
BEGIN NOT ATOMIC
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'jobs' AND column_name = 'employer_id') THEN
    UPDATE `jobs` j JOIN `employers` e ON e.`user_id` = j.`employer_id` SET j.`company_id` = e.`id` WHERE j.`company_id` IS NULL;
  END IF;
END$$
DELIMITER ;

-- Salary backfill. Only rows that have no structured value yet are touched, so a second run changes nothing. Understood shapes
-- (case-insensitive, with or without Vietnamese diacritics):
--   "Thoả thuận" / "Thương lượng" / "Negotiable"                     -> negotiable
--   "15-20 triệu", "15 – 20 tr", "15.5-20 triệu/tháng", "15 triệu - 20 triệu"  -> VND, millions
--   "Từ 20 triệu" / "Trên 20" = min only; "Tới 30 triệu" / "Up to 30 triệu" = max only; "20 triệu" = exact
--   "$1000", "1000 USD", "$1,000 - $2,000", "1000-2000 USD", "Từ $1,000"  -> USD
-- Anything else keeps NULL (and the `salary` text) so nothing is guessed: "Cạnh tranh", "15-20" (no unit), "Từ 10 đến 15 triệu" …
SET @sal_n = '[0-9]+([.,][0-9]+)?';
SET @sal_unit = '(triệu|trieu|tr|million|m)';
SET @sal_min_only = '(từ|tu|trên|tren|from|over)';
SET @sal_max_only = '(tới|toi|đến|den|up[[:space:]]+to|tối[[:space:]]+đa|toi[[:space:]]+da)';

UPDATE `jobs`
  SET `salary_negotiable` = 1
  WHERE `salary_min` IS NULL AND `salary_max` IS NULL AND `salary_negotiable` = 0 AND `salary` IS NOT NULL
    AND `salary` REGEXP '^[[:space:]]*((thoả|thỏa|thoa)[[:space:]]+(thuận|thuan)|(thương|thuong)[[:space:]]+(lượng|luong)|negotiable)';

-- VND range in millions: the first unit is optional ("15 triệu - 20 triệu"), the second is required
UPDATE `jobs`
  SET `salary_min` = ROUND(CAST(REPLACE(REGEXP_SUBSTR(`salary`, @sal_n), ',', '.') AS DECIMAL(12,3)) * 1000000),
      `salary_max` = ROUND(CAST(REPLACE(REGEXP_SUBSTR(REGEXP_REPLACE(`salary`, CONCAT('^[^0-9]*', @sal_n), ''), @sal_n), ',', '.') AS DECIMAL(12,3)) * 1000000),
      `salary_currency` = 'VND'
  WHERE `salary_min` IS NULL AND `salary_max` IS NULL AND `salary_negotiable` = 0 AND `salary` IS NOT NULL
    AND `salary` REGEXP CONCAT('^[[:space:]]*', @sal_n, '[[:space:]]*', @sal_unit, '?[[:space:]]*[-–—][[:space:]]*', @sal_n, '[[:space:]]*', @sal_unit, '([[:space:]/]|$)');

-- VND single amount in millions; with a "from"/"up to" word it is a bound, bare it is exact. "20 triệu - 30 triệu" is NOT this shape (handled above).
UPDATE `jobs`
  SET `salary_min` = IF(`salary` REGEXP CONCAT('^[[:space:]]*', @sal_max_only), NULL, ROUND(CAST(REPLACE(REGEXP_SUBSTR(`salary`, @sal_n), ',', '.') AS DECIMAL(12,3)) * 1000000)),
      `salary_max` = IF(`salary` REGEXP CONCAT('^[[:space:]]*', @sal_min_only), NULL, ROUND(CAST(REPLACE(REGEXP_SUBSTR(`salary`, @sal_n), ',', '.') AS DECIMAL(12,3)) * 1000000)),
      `salary_currency` = 'VND'
  WHERE `salary_min` IS NULL AND `salary_max` IS NULL AND `salary_negotiable` = 0 AND `salary` IS NOT NULL
    AND `salary` REGEXP CONCAT('^[[:space:]]*(', @sal_min_only, '|', @sal_max_only, ')?[[:space:]]*', @sal_n, '[[:space:]]*', @sal_unit, '([[:space:]]*/[^0-9]*)?[[:space:]]*$');

-- USD with a bound word ("Từ $1,000" = min only, "Tới $2,000" = max only)
UPDATE `jobs`
  SET `salary_currency` = 'USD',
      `salary_min` = IF(`salary` REGEXP CONCAT('^[[:space:]]*', @sal_max_only), NULL, CAST(REPLACE(REGEXP_SUBSTR(`salary`, '[0-9][0-9,]*'), ',', '') AS UNSIGNED)),
      `salary_max` = IF(`salary` REGEXP CONCAT('^[[:space:]]*', @sal_min_only), NULL, CAST(REPLACE(REGEXP_SUBSTR(`salary`, '[0-9][0-9,]*'), ',', '') AS UNSIGNED))
  WHERE `salary_min` IS NULL AND `salary_max` IS NULL AND `salary_negotiable` = 0 AND `salary` IS NOT NULL
    AND `salary` REGEXP CONCAT('^[[:space:]]*(', @sal_min_only, '|', @sal_max_only, ')[[:space:]]*(\\$[[:space:]]*[0-9][0-9,]*|[0-9][0-9,]*[[:space:]]*(usd|\\$))[[:space:]]*$');

-- USD (thousands separators are commas: "$1,000"); a range has two numbers, anything else one
UPDATE `jobs`
  SET `salary_currency` = 'USD',
      `salary_min` = CAST(REPLACE(REGEXP_SUBSTR(`salary`, '[0-9][0-9,]*'), ',', '') AS UNSIGNED),
      `salary_max` = CAST(REPLACE(IF(`salary` REGEXP '[0-9][0-9,]*[^0-9,]+[0-9][0-9,]*', REGEXP_SUBSTR(REGEXP_REPLACE(`salary`, '^[^0-9]*[0-9][0-9,]*', ''), '[0-9][0-9,]*'), REGEXP_SUBSTR(`salary`, '[0-9][0-9,]*')), ',', '') AS UNSIGNED)
  WHERE `salary_min` IS NULL AND `salary_max` IS NULL AND `salary_negotiable` = 0 AND `salary` IS NOT NULL
    AND (`salary` REGEXP '^[[:space:]]*\\$[[:space:]]*[0-9]' OR `salary` REGEXP '^[[:space:]]*[0-9][0-9,]*([[:space:]]*[-–—][[:space:]]*\\$?[[:space:]]*[0-9][0-9,]*)?[[:space:]]*(usd|\\$)[[:space:]]*$')
    AND `salary` NOT REGEXP '(triệu|trieu|million)';

-- 7. Applications -----------------------------------------------------------------------------------------------------------------------
-- A CHECK-constrained VARCHAR instead of an ENUM: adding a pipeline stage is a one-line constraint change, not a table rebuild.
-- `cv_file_id` is the CV the candidate submitted with THIS application (an immutable snapshot, NEW-20).
ALTER TABLE `applications`
  MODIFY COLUMN `status` varchar(20) NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS `cv_file_id` int(11) DEFAULT NULL,
  DROP CONSTRAINT IF EXISTS `chk_applications_status`,
  ADD CONSTRAINT `chk_applications_status` CHECK (`status` IN ('new', 'reviewing', 'shortlisted', 'interview', 'hired', 'rejected', 'withdrawn')),
  ADD CONSTRAINT `fk_applications_cv_file` FOREIGN KEY IF NOT EXISTS (`cv_file_id`) REFERENCES `stored_files` (`id`) ON DELETE SET NULL;

-- 8. Tables for the auth flows that need them ------------------------------------------------------------------------------------------
-- Only SHA-256/HMAC digests are stored, never the token. No IP address is kept (SEC-20).
--   refresh_tokens: rotating. Using a token revokes it and issues a successor (`replaced_by_id`); presenting an already revoked
--   token means theft, and the whole `family_id` is revoked.
CREATE TABLE IF NOT EXISTS `refresh_tokens` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `user_id` int(11) NOT NULL,
  `family_id` char(32) NOT NULL,
  `token_hash` char(64) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
  `expires_at` datetime NOT NULL,
  `revoked_at` datetime DEFAULT NULL,
  `replaced_by_id` bigint(20) unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_refresh_tokens_hash` (`token_hash`),
  KEY `idx_refresh_tokens_user` (`user_id`, `revoked_at`),
  KEY `idx_refresh_tokens_family` (`family_id`),
  KEY `idx_refresh_tokens_expiry` (`expires_at`),
  CONSTRAINT `fk_refresh_tokens_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--   email_verifications: one row per address being verified, so the same table serves sign-up and e-mail change (BUG-22, NEW-91):
--   `email` is the address the link was sent to, which is not necessarily `users.email` yet. Single use: `verified_at` is set once.
CREATE TABLE IF NOT EXISTS `email_verifications` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `user_id` int(11) NOT NULL,
  `email` varchar(254) NOT NULL,
  `token_hash` char(64) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
  `expires_at` datetime NOT NULL,
  `verified_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_email_verifications_hash` (`token_hash`),
  KEY `idx_email_verifications_user` (`user_id`, `id`),
  CONSTRAINT `fk_email_verifications_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Indexes ------------------------------------------------------------------------------------------------------------------------------
--   idx_jobs_public_list      WHERE status = 'active' AND deleted_at IS NULL ORDER BY created_at DESC, id DESC (public list, keyset paging)
--   idx_jobs_category_status  category filter + category counts
--   idx_jobs_company          an employer's own list (the FK index, named explicitly)
--   idx_users_role            admin lists and site counters
--   idx_applications_job_status  employer counters per status
--   idx_otp_tokens_lookup     legacy table, still read by PHP (NEW-102)
ALTER TABLE `jobs`
  ADD KEY IF NOT EXISTS `idx_jobs_public_list` (`status`, `deleted_at`, `created_at`, `id`),
  ADD KEY IF NOT EXISTS `idx_jobs_category_status` (`category_id`, `status`, `deleted_at`),
  ADD KEY IF NOT EXISTS `idx_jobs_company` (`company_id`, `status`);
ALTER TABLE `users` ADD KEY IF NOT EXISTS `idx_users_role` (`role`, `status`, `deleted_at`);
ALTER TABLE `applications` ADD KEY IF NOT EXISTS `idx_applications_job_status` (`job_id`, `status`);
ALTER TABLE `otp_tokens` ADD KEY IF NOT EXISTS `idx_otp_tokens_lookup` (`email`, `used`, `expires_at`);

-- 10. UTC defaults ----------------------------------------------------------------------------------------------------------------------------
-- The application also writes UTC, so the database time zone can no longer move a stored time. (MODIFY, not ALTER COLUMN … SET DEFAULT:
-- MariaDB 10.11 accepts the latter for an expression default but leaves the old default in place.) The columns stay nullable, as before.
ALTER TABLE `users` MODIFY COLUMN `created_at` datetime DEFAULT (utc_timestamp());
ALTER TABLE `categories` MODIFY COLUMN `created_at` datetime DEFAULT (utc_timestamp());
ALTER TABLE `jobs` MODIFY COLUMN `created_at` datetime DEFAULT (utc_timestamp());
ALTER TABLE `applications` MODIFY COLUMN `applied_at` datetime DEFAULT (utc_timestamp());
ALTER TABLE `saved_jobs` MODIFY COLUMN `saved_at` datetime DEFAULT (utc_timestamp());
ALTER TABLE `site_ratings` MODIFY COLUMN `created_at` datetime DEFAULT (utc_timestamp());
ALTER TABLE `contact_messages` MODIFY COLUMN `created_at` datetime DEFAULT (utc_timestamp());

INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES ('004', 'MIG-03 schema redesign: employers, structured salary, soft delete, stored_files, refresh_tokens, email_verifications, indexes, UTC defaults');
