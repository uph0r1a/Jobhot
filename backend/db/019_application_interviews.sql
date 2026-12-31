-- NEW-167: one current interview proposal per application, visible only to the applicant and the hiring account
-- that made it (employer_id is a users.id, like application_messages). Safe to run twice.
CREATE TABLE IF NOT EXISTS `application_interviews` (
  `application_id` int(11) NOT NULL,
  `employer_id` int(11) NOT NULL,
  `starts_at` datetime NOT NULL COMMENT 'UTC',
  `time_zone` varchar(64) NOT NULL,
  `duration_minutes` int(11) NOT NULL,
  `details` varchar(1000) NOT NULL,
  `status` varchar(16) NOT NULL,
  `revision` int(11) NOT NULL,
  PRIMARY KEY (`application_id`),
  CONSTRAINT `fk_application_interviews_application` FOREIGN KEY (`application_id`) REFERENCES `applications` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_application_interviews_employer` FOREIGN KEY (`employer_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
