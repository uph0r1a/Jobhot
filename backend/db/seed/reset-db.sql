-- NEW-100: the teardown for seed/jobhot.sql. DELETES THE WHOLE `jobhot` DATABASE AND EVERY ROW IN IT: local and CI databases only.
--   mariadb < backend/db/seed/reset-db.sql && mariadb < backend/db/seed/jobhot.sql
-- (scripts/reset-db.sh does both and then applies the patches in backend/db.)
DROP DATABASE IF EXISTS `jobhot`;
