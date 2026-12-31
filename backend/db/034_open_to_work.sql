-- FEAT-14: seekers who opted in to be found, and who has written to them. No row = not findable. Safe to run twice.
CREATE TABLE IF NOT EXISTS `seeker_open` (
  `user_id` int(11) NOT NULL,
  `opened_at` datetime NOT NULL,
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_seeker_open_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `seeker_contacts` (
  `employer_id` int(11) NOT NULL,
  `seeker_id` int(11) NOT NULL,
  `sent_at` datetime NOT NULL,
  PRIMARY KEY (`employer_id`, `seeker_id`),
  CONSTRAINT `fk_seeker_contacts_employer` FOREIGN KEY (`employer_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_seeker_contacts_seeker` FOREIGN KEY (`seeker_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
