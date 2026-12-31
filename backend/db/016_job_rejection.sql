-- NEW-52: a moderator can reject a posting with a reason. The `rejected` value is in 004_job_status_default_pending.sql, because every deploy runs
-- every patch again and a shorter list there would break on the first rejected row. Safe to run twice.
ALTER TABLE `jobs` ADD COLUMN IF NOT EXISTS `reject_reason` varchar(500) DEFAULT NULL;
