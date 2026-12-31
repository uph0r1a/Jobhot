-- FEAT-04: a job can require a CV, and an application can carry a cover letter. Safe to run twice.
ALTER TABLE `jobs` ADD COLUMN IF NOT EXISTS `requires_cv` tinyint(1) NOT NULL DEFAULT 0;
ALTER TABLE `applications` ADD COLUMN IF NOT EXISTS `cover_letter` varchar(2000) DEFAULT NULL;
