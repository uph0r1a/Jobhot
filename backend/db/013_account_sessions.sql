-- FEAT-06: the tables patch 004 prepared (refresh_tokens = one row per signed-in session, email_verifications = a pending e-mail change) gain what the feature needs. Safe to run twice.
ALTER TABLE `refresh_tokens` ADD COLUMN IF NOT EXISTS `user_agent` varchar(200) NOT NULL DEFAULT '';
ALTER TABLE `email_verifications` ADD COLUMN IF NOT EXISTS `attempts` int(11) NOT NULL DEFAULT 0;
