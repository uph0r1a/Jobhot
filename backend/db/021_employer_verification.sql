-- NEW-126: employer verification. NEW-127: why a posting was sent to moderation. Safe to run twice.
ALTER TABLE `employers` ADD COLUMN IF NOT EXISTS `tax_code` varchar(14) DEFAULT NULL;
ALTER TABLE `employers` ADD COLUMN IF NOT EXISTS `verified_at` datetime DEFAULT NULL;
ALTER TABLE `jobs` ADD COLUMN IF NOT EXISTS `screening_flags` varchar(100) DEFAULT NULL;
