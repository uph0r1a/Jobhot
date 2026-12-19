-- Forward-only SQL patch (EF Core migrations replace this folder at the schema redesign, TODO §9 step 3).
-- Applied by scripts/reset-db.sh for local scratch databases; apply it by hand to any other database BEFORE deploying the API.
--
-- Stores what the contact form sends, so a message is never lost while no e-mail provider is configured.
-- `notified_at` stays NULL until a (future) mailer has told the administrator about it.
CREATE TABLE IF NOT EXISTS `contact_messages` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `email` varchar(150) NOT NULL,
  `message` text NOT NULL,
  `ip` varchar(45) DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  `notified_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_contact_unnotified` (`notified_at`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
