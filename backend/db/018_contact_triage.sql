-- NEW-179: administrators triage the contact inbox. Every existing message starts as unhandled. resolved_at is UTC and set only while a message is resolved. Safe to run twice.
ALTER TABLE `contact_messages`
  ADD COLUMN IF NOT EXISTS `status` varchar(12) NOT NULL DEFAULT 'unhandled',
  ADD COLUMN IF NOT EXISTS `resolved_at` datetime DEFAULT NULL;

ALTER TABLE `contact_messages` ADD KEY IF NOT EXISTS `idx_contact_messages_status` (`status`, `id`);

INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES ('018', 'NEW-179: contact message triage');
