-- EDGE-37: accounts already soft-deleted give their e-mail address back. Safe to run twice.
UPDATE `users` SET `email` = CONCAT('deleted-', `id`, '@deleted.invalid') WHERE `deleted_at` IS NOT NULL AND `email` NOT LIKE '%@deleted.invalid';
