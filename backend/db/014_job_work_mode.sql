-- FEAT-08: where the work is done. NULL = the posting does not say (every job posted before this column). Safe to run twice.
ALTER TABLE `jobs` ADD COLUMN IF NOT EXISTS `work_mode` VARCHAR(10) DEFAULT NULL;
