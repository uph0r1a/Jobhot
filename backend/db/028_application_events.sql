-- FEAT-03: status history of an application. seen_at is when the applicant saw the change (the in-app "new" marker). Safe to run twice.
CREATE TABLE IF NOT EXISTS `application_events` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `application_id` int(11) NOT NULL,
  `status` varchar(20) NOT NULL,
  `created_at` datetime NOT NULL,
  `seen_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_application_events_application` (`application_id`),
  CONSTRAINT `fk_application_events_application` FOREIGN KEY (`application_id`) REFERENCES `applications` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
