-- SEC-20: the API now stores only the network part of a sender's address (IPv4 /24, IPv6 /48). This shortens the rows written before.
-- Safe to run again, and to run again after scripts/import of legacy data. Apply before or after deploying the API.
UPDATE `contact_messages` SET `ip` = SUBSTRING(`ip`, 8) WHERE `ip` LIKE '::ffff:%.%';
UPDATE `site_ratings` SET `ip` = SUBSTRING(`ip`, 8) WHERE `ip` LIKE '::ffff:%.%';
UPDATE `contact_messages` SET `ip` = CASE
    WHEN INET6_ATON(`ip`) IS NULL THEN NULL
    WHEN LENGTH(INET6_ATON(`ip`)) = 4 THEN CONCAT(SUBSTRING_INDEX(`ip`, '.', 3), '.0')
    ELSE INET6_NTOA(UNHEX(CONCAT(SUBSTRING(HEX(INET6_ATON(`ip`)), 1, 12), REPEAT('0', 20))))
  END WHERE `ip` IS NOT NULL;
UPDATE `site_ratings` SET `ip` = CASE
    WHEN INET6_ATON(`ip`) IS NULL THEN NULL
    WHEN LENGTH(INET6_ATON(`ip`)) = 4 THEN CONCAT(SUBSTRING_INDEX(`ip`, '.', 3), '.0')
    ELSE INET6_NTOA(UNHEX(CONCAT(SUBSTRING(HEX(INET6_ATON(`ip`)), 1, 12), REPEAT('0', 20))))
  END WHERE `ip` IS NOT NULL;
