-- Forward-only SQL patch (NEW-04, BUG-43). Safe to run twice. MariaDB only (docs/decisions/0006-mariadb-only.md).
-- 1) backend/db/seed/jobhot.sql used to end with an ALTER TABLE that added these four columns to `users`; they are in its CREATE TABLE now.
--    A database created from an OLDER seed (its `users` table already existed without them) gets them here instead.
-- Not after patch 010, which drops these columns for good (every deploy runs every patch again).
DELIMITER $$
BEGIN NOT ATOMIC
  IF NOT EXISTS (SELECT 1 FROM `schema_migrations` WHERE `version` = '010') THEN
    ALTER TABLE `users`
      ADD COLUMN IF NOT EXISTS `cv_data` LONGTEXT DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS `cv_name` VARCHAR(255) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS `website` VARCHAR(255) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS `company_size` VARCHAR(50) DEFAULT NULL;
  END IF;
END$$
DELIMITER ;

-- 2) One collation everywhere. Patches 001-003 first created their tables as utf8mb4_general_ci while the seed (and the database default) is
--    utf8mb4_unicode_ci. Convert any table still on the old collation; on a database that already matches this changes nothing.
ALTER TABLE `contact_messages` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `password_resets` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `admin_audit_log` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
