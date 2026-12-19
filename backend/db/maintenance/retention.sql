-- SEC-20 / GO-07: data retention. NOT a numbered patch: it is run on a schedule (scripts/retention.sh), never by reset-db.sh.
-- It does exactly what the Privacy Policy (src/pages/Privacy.tsx, section "Thời gian lưu trữ") promises, and nothing more:
--   1. IP addresses stored with contact messages and site ratings are blanked after 12 months (the message / rating itself stays).
--   2. Password-reset requests are deleted 30 days after they were created (they are only useful for minutes).
-- Safe to run repeatedly. Review the counts it prints before scheduling it.
UPDATE `contact_messages` SET `ip` = NULL WHERE `ip` IS NOT NULL AND `created_at` < (UTC_TIMESTAMP() - INTERVAL 12 MONTH);
SELECT ROW_COUNT() AS contact_ips_cleared;
UPDATE `site_ratings` SET `ip` = NULL WHERE `ip` IS NOT NULL AND `created_at` < (UTC_TIMESTAMP() - INTERVAL 12 MONTH);
SELECT ROW_COUNT() AS rating_ips_cleared;
DELETE FROM `password_resets` WHERE `created_at` < (UTC_TIMESTAMP() - INTERVAL 30 DAY);
SELECT ROW_COUNT() AS password_resets_deleted;
