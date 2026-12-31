-- FEAT-02: the employer's private note on an application. employer_id keeps it from a later owner of the posting. Safe to run twice.
CREATE TABLE IF NOT EXISTS `application_notes` (
  `application_id` int(11) NOT NULL,
  `employer_id` int(11) NOT NULL,
  `note` varchar(2000) NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`application_id`),
  KEY `ix_application_notes_employer` (`employer_id`),
  CONSTRAINT `fk_application_notes_application` FOREIGN KEY (`application_id`) REFERENCES `applications` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
