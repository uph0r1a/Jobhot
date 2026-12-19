-- Forward-only SQL patch (EF Core migrations replace this folder at the schema redesign, TODO §9 step 3).
-- Applied by scripts/reset-db.sh for local scratch databases; apply it by hand to any other database BEFORE deploying the API.
--
-- "Forgot password" requests. Replaces the legacy `otp_tokens` table, which kept the 6-digit code in plain text, never counted
-- wrong guesses and let a (forgeable) stateless token reset the password more than once (SEC-02, SEC-06, SEC-15, NEW-12).
--   * otp_hash / reset_token_hash are keyed HMAC-SHA256 hex digests (key: configuration `Security:HashKey`), never the secrets.
--   * every time is UTC and is written by the application, so the database time zone cannot shift an expiry.
--   * used_at is set when the request is spent or dead; a request is "open" while used_at and verified_at are both NULL.
CREATE TABLE IF NOT EXISTS `password_resets` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `email` varchar(150) NOT NULL,
  `otp_hash` char(64) NOT NULL,
  `otp_expires_at` datetime NOT NULL,
  `attempts` int(11) NOT NULL DEFAULT 0,
  `verified_at` datetime DEFAULT NULL,
  `reset_token_hash` char(64) DEFAULT NULL,
  `reset_expires_at` datetime DEFAULT NULL,
  `used_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_password_resets_token` (`reset_token_hash`),
  KEY `idx_password_resets_email` (`email`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
