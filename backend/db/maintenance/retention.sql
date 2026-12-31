-- SEC-20 / GO-07: data retention. NOT a numbered patch: it is run on a schedule (scripts/retention.sh), never by reset-db.sh.
-- It does exactly what the Privacy Policy (src/pages/Privacy.tsx, section "Thời gian lưu trữ") promises, and nothing more:
--   1. IP addresses stored with contact messages and site ratings are blanked after 12 months (the message / rating itself stays).
--      NEW-23: ratings no longer store an address (patch 042); the line below only catches rows from an older API.
--      A rating keeps its score, comment, time, publish flag and a random submission id until an administrator or the owner removes it.
--   2. Password-reset requests are deleted 30 days after they were created (they are only useful for minutes).
--   3. Legacy one-time codes (`otp_tokens`, stored in plain text; nothing writes them any more) are deleted once used, or a day after they expired (FEAT-31, NEW-101).
-- Safe to run repeatedly. Review the counts it prints before scheduling it.
UPDATE `contact_messages` SET `ip` = NULL WHERE `ip` IS NOT NULL AND `created_at` < (UTC_TIMESTAMP() - INTERVAL 12 MONTH);
SELECT ROW_COUNT() AS contact_ips_cleared;
UPDATE `site_ratings` SET `ip` = NULL WHERE `ip` IS NOT NULL AND `created_at` < (UTC_TIMESTAMP() - INTERVAL 12 MONTH);
SELECT ROW_COUNT() AS rating_ips_cleared;
DELETE FROM `password_resets` WHERE `created_at` < (UTC_TIMESTAMP() - INTERVAL 30 DAY);
SELECT ROW_COUNT() AS password_resets_deleted;
DELETE FROM `otp_tokens` WHERE `used` = 1 OR `expires_at` < (UTC_TIMESTAMP() - INTERVAL 1 DAY);
SELECT ROW_COUNT() AS legacy_codes_deleted;
DELETE FROM `refresh_tokens` WHERE `expires_at` < (UTC_TIMESTAMP() - INTERVAL 30 DAY);
SELECT ROW_COUNT() AS sessions_deleted;
-- NEW-225: a notification subscription whose sign-in session is over is never used again.
DELETE FROM `push_subscriptions` WHERE NOT EXISTS (SELECT 1 FROM `refresh_tokens` s WHERE s.`family_id` = `push_subscriptions`.`session_id` AND s.`revoked_at` IS NULL AND s.`expires_at` > UTC_TIMESTAMP());
SELECT ROW_COUNT() AS push_subscriptions_deleted;
DELETE FROM `email_verifications` WHERE `created_at` < (UTC_TIMESTAMP() - INTERVAL 30 DAY);
SELECT ROW_COUNT() AS email_changes_deleted;
