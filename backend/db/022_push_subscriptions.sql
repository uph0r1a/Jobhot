-- NEW-225: browsers that asked for notifications. One row per push endpoint, tied to the sign-in session that created it, so a signed-out
-- or revoked session gets nothing. Safe to run twice.
CREATE TABLE IF NOT EXISTS `push_subscriptions` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `user_id` int(11) NOT NULL,
  `session_id` varchar(100) NOT NULL,
  -- SHA-256 of the endpoint: the address is too long for a unique index.
  `endpoint_hash` char(64) NOT NULL,
  `endpoint` varchar(1000) NOT NULL,
  `p256dh` varchar(100) NOT NULL,
  `auth` varchar(40) NOT NULL,
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_push_endpoint` (`endpoint_hash`),
  KEY `ix_push_user` (`user_id`),
  CONSTRAINT `fk_push_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
