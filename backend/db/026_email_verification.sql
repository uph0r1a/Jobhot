-- FEAT-05: accounts that still have to confirm their address. Existing rows default to 0, so nobody who already uses the site is locked
-- out; new sign-ups are set to 1 by the API while mail is configured. `email_verified_at` already exists (004). Safe to run twice.
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `email_verification_required` tinyint(1) NOT NULL DEFAULT 0;
