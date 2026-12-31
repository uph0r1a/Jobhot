-- FEAT-24: the language of the mails and push notices a person gets. NULL = not chosen yet (Vietnamese). Safe to run twice.
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `language` varchar(2) DEFAULT NULL;
