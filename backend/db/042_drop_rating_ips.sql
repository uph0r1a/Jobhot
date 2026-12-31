-- NEW-23: a rating needs no address. Nothing reads it; abuse is limited per address in memory and ratings are moderated.
-- The column stays (dropping it cannot be undone). Safe to run twice; run it again after the old API is gone.
UPDATE `site_ratings` SET `ip` = NULL WHERE `ip` IS NOT NULL;
