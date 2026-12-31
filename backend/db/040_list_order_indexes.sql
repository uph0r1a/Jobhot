-- BUG-41: the two "filter, newest first" lists that still sorted their rows. Safe to run twice.
ALTER TABLE `users` ADD INDEX IF NOT EXISTS `idx_users_role_created` (`role`, `deleted_at`, `created_at`);
ALTER TABLE `jobs` ADD INDEX IF NOT EXISTS `idx_jobs_category_newest` (`category_id`, `status`, `deleted_at`, `created_at`);
INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES ('040', 'BUG-41: indexes for filtered lists in date order');
