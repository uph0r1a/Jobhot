-- Forward-only SQL patch (NEW-44, GO-08). A job inserted without naming a status used to become `active` and skip moderation.
-- The column default is now `pending`; `active` and `closed` are only ever set by an explicit action (admin approval, employer close/reopen).
-- Existing rows keep their status. Safe to run twice. Apply it by hand to any database that was created from an older backend/db/seed/jobhot.sql.
ALTER TABLE `jobs` MODIFY COLUMN `status` ENUM('pending', 'active', 'closed', 'rejected') NOT NULL DEFAULT 'pending';
