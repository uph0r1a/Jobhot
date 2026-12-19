-- Forward-only SQL patch (EF Core migrations replace this folder at the schema redesign, TODO §9 step 3).
-- Applied by scripts/reset-db.sh for local scratch databases; apply it by hand to any other database BEFORE deploying the API.

-- 1. Session revocation (SEC-16). A bearer token carries its issue time; a token issued before this timestamp is refused.
--    UTC, whole seconds (DATETIME has no fractional part). NULL = the password was never changed since this column exists.
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `password_changed_at` datetime DEFAULT NULL;

-- 2. Audit trail of administrator actions (SEC-19). Append-only by convention: the application only ever INSERTs and SELECTs.
--    `target_label` is a snapshot (e-mail, job title …) because the target may be deleted later; `details` lists the fields
--    that changed (never passwords, never e-mail values). No foreign key on admin_id: the log must outlive the account.
CREATE TABLE IF NOT EXISTS `admin_audit_log` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `admin_id` int(11) NOT NULL,
  `action` varchar(50) NOT NULL,
  `target_type` varchar(30) NOT NULL,
  `target_id` int(11) DEFAULT NULL,
  `target_label` varchar(255) DEFAULT NULL,
  `details` varchar(1000) DEFAULT NULL,
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_audit_action` (`action`, `id`),
  KEY `idx_audit_admin` (`admin_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
