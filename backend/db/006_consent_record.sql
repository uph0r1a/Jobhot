-- SEC-20 / GO-07: record which version of the Terms and Privacy Policy a person accepted at sign-up, and when.
-- Applied by scripts/reset-db.sh for local scratch databases; apply it by hand to any other database BEFORE deploying the API.
-- Existing accounts keep NULL (they signed up before the consent text existed); the version string is LegalDocuments.Version in the API
-- and LEGAL_VERSION in src/lib/legal.ts (a test keeps them equal).
ALTER TABLE `users`
  ADD COLUMN IF NOT EXISTS `consent_version` VARCHAR(20) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS `consent_at` DATETIME DEFAULT NULL;
