-- MIG-08: the CONTRACT half of patch 004 (expand/contract). Drops the legacy columns nothing reads any more. Safe to run twice.
-- IRREVERSIBLE, and a .NET API from before this patch cannot run on the result: back up first; rolling back the release means restoring that backup.
-- It stops, changing nothing, while a CV or avatar exists ONLY as base64 in `users` (no stored file): backend/import/legacy_import.py moves them to files
-- (docs/legacy-import.md, "Blobs that could not be converted").
-- `users.address` and `users.bio` stay, because job seekers use them; for employer accounts they were the company profile (copied to `employers`) and are cleared.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

DELIMITER $$
BEGIN NOT ATOMIC
  DECLARE unconverted INT DEFAULT 0;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'cv_data') THEN
    SELECT COUNT(*) INTO @n FROM `users` WHERE `cv_data` IS NOT NULL AND `cv_data` <> '' AND `cv_file_id` IS NULL;
    SET unconverted = unconverted + @n;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'avatar') THEN
    SELECT COUNT(*) INTO @n FROM `users` WHERE `avatar` IS NOT NULL AND `avatar` <> '' AND `avatar_file_id` IS NULL;
    SET unconverted = unconverted + @n;
  END IF;
  IF unconverted > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'patch 010 refused: some CVs or avatars exist only as base64 in users. See docs/legacy-import.md';
  END IF;

  -- Last backfill for rows that appeared after patch 004 ran, then clear the company text left in the shared columns.
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'company') THEN
    INSERT INTO `employers` (`user_id`, `name`, `industry`, `website`, `company_size`, `address`, `phone`, `description`, `created_at`)
      SELECT u.`id`, u.`company`, u.`industry`, u.`website`, u.`company_size`, u.`address`, u.`phone`, u.`bio`, COALESCE(u.`created_at`, utc_timestamp())
      FROM `users` u
      WHERE u.`role` = 'employer' AND NOT EXISTS (SELECT 1 FROM `employers` e WHERE e.`user_id` = u.`id`);
    UPDATE `users` u JOIN `employers` e ON e.`user_id` = u.`id` SET u.`address` = NULL, u.`bio` = NULL WHERE u.`role` = 'employer';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'jobs' AND column_name = 'employer_id') THEN
    UPDATE `jobs` j JOIN `employers` e ON e.`user_id` = j.`employer_id` SET j.`company_id` = e.`id` WHERE j.`company_id` IS NULL;
    FOR fk IN (SELECT constraint_name AS name FROM information_schema.key_column_usage
               WHERE table_schema = DATABASE() AND table_name = 'jobs' AND column_name = 'employer_id' AND referenced_table_name IS NOT NULL)
    DO
      EXECUTE IMMEDIATE CONCAT('ALTER TABLE `jobs` DROP FOREIGN KEY `', fk.name, '`');
    END FOR;
    ALTER TABLE `jobs` DROP COLUMN `employer_id`;
  END IF;

  ALTER TABLE `users`
    DROP COLUMN IF EXISTS `company`,
    DROP COLUMN IF EXISTS `website`,
    DROP COLUMN IF EXISTS `company_size`,
    DROP COLUMN IF EXISTS `cv_data`,
    DROP COLUMN IF EXISTS `cv_name`,
    DROP COLUMN IF EXISTS `avatar`;
END$$
DELIMITER ;

INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES ('010', 'MIG-08 contract: legacy company, CV, avatar and jobs.employer_id columns dropped');
