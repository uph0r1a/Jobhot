-- NEW-125: deadline and waiting-application reminders. No preference row = both on. Safe to run twice.
CREATE TABLE IF NOT EXISTS `reminder_preferences` (
  `user_id` int(11) NOT NULL,
  `deadlines` tinyint(1) NOT NULL DEFAULT 1,
  `stale_applications` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_reminder_preferences_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `reminders_sent` (
  `kind` varchar(32) NOT NULL,
  `ref_id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `bucket` int(11) NOT NULL,
  `sent_at` datetime NOT NULL,
  PRIMARY KEY (`kind`, `ref_id`, `user_id`, `bucket`),
  CONSTRAINT `fk_reminders_sent_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
