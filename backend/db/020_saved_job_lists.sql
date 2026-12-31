-- NEW-155: a seeker's private lists of saved jobs. A bookmark with list_id NULL is in the default "unsorted" view,
-- so existing bookmarks need no data change. Deleting a list keeps its bookmarks. Safe to run twice.
CREATE TABLE IF NOT EXISTS `saved_job_lists` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `user_id` int(11) NOT NULL,
  -- the project collation ignores case and most accents, so such variants count as the same name.
  `name` varchar(50) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_saved_job_lists_name` (`user_id`, `name`),
  CONSTRAINT `fk_saved_job_lists_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
ALTER TABLE `saved_jobs` ADD COLUMN IF NOT EXISTS `list_id` int(11) DEFAULT NULL;
ALTER TABLE `saved_jobs` ADD CONSTRAINT `fk_saved_jobs_list` FOREIGN KEY IF NOT EXISTS (`list_id`)
  REFERENCES `saved_job_lists` (`id`) ON DELETE SET NULL;
