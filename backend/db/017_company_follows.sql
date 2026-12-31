-- NEW-185: the companies a job seeker follows. Private to that seeker: nothing reads it by company. Safe to run twice.
CREATE TABLE IF NOT EXISTS `company_follows` (
  `user_id` int(11) NOT NULL,
  `employer_id` int(11) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT utc_timestamp(),
  PRIMARY KEY (`user_id`, `employer_id`),
  CONSTRAINT `fk_company_follows_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_company_follows_employer` FOREIGN KEY (`employer_id`) REFERENCES `employers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
