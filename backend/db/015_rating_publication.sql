-- FEAT-22: a site rating is shown publicly only after an administrator publishes it. Every existing row stays private. Safe to run twice.
ALTER TABLE `site_ratings` ADD COLUMN IF NOT EXISTS `published` TINYINT(1) NOT NULL DEFAULT 0;
