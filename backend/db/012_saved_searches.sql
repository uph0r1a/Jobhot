-- FEAT-15: a job seeker's saved searches, and which jobs each one's e-mail alert has already covered. Safe to run again (every deploy runs every patch).

CREATE TABLE IF NOT EXISTS `saved_searches` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `label` varchar(200) NOT NULL,
  `query` varchar(500) NOT NULL,
  `alerts` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` datetime NOT NULL DEFAULT utc_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_saved_search` (`user_id`, `query`),
  CONSTRAINT `fk_saved_search_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `saved_search_jobs` (
  `search_id` int NOT NULL,
  `job_id` int NOT NULL,
  PRIMARY KEY (`search_id`, `job_id`),
  CONSTRAINT `fk_search_job_search` FOREIGN KEY (`search_id`) REFERENCES `saved_searches` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_search_job_job` FOREIGN KEY (`job_id`) REFERENCES `jobs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES ('012', 'FEAT-15: saved searches and job alerts');
