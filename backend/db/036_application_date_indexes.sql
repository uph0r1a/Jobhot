-- PRAC-22: a seeker's applications are listed newest first, and the admin charts read applications since a date. Safe to run twice.
ALTER TABLE `applications` ADD INDEX IF NOT EXISTS `idx_applications_user_applied` (`user_id`, `applied_at`);
ALTER TABLE `applications` ADD INDEX IF NOT EXISTS `idx_applications_applied` (`applied_at`);
INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES ('036', 'PRAC-22: indexes on application dates');
