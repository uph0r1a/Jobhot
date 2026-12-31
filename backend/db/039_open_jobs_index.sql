-- NEW-108: counting the open postings (the list's total, the site stats) read every matching row, text and all: 0.8 s at 50,000 jobs.
-- This index answers both counts by itself. Safe to run twice.
ALTER TABLE `jobs` ADD INDEX IF NOT EXISTS `idx_jobs_open` (`status`, `deleted_at`, `deadline`, `company`);
INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES ('039', 'NEW-108: covering index for the open-job counts');
