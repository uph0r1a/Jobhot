-- BUG-36: the random id a browser gives its site rating, so the same submission sent twice is one row. NULL for older rows and for callers that send
-- none (a unique index ignores NULLs). Safe to run twice.
ALTER TABLE `site_ratings` ADD COLUMN IF NOT EXISTS `submission_id` CHAR(36) NULL;
ALTER TABLE `site_ratings` ADD UNIQUE INDEX IF NOT EXISTS `uq_site_ratings_submission` (`submission_id`);
INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES ('041', 'BUG-36: one site rating per submission id');
