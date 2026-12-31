-- FEAT-10: a seeker's report of a posting. One per person and job. Safe to run twice.
CREATE TABLE IF NOT EXISTS `job_reports` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `job_id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `reason` varchar(500) NOT NULL,
  `created_at` datetime NOT NULL,
  `resolved_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_job_reports_job_user` (`job_id`, `user_id`),
  KEY `idx_job_reports_open` (`resolved_at`, `created_at`),
  CONSTRAINT `fk_job_reports_job` FOREIGN KEY (`job_id`) REFERENCES `jobs` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_job_reports_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
