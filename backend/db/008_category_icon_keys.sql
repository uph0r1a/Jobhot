-- 008 (UI-04): category icons are icon keys (a lucide name the front end draws), no longer emoji characters.
-- The column was VARCHAR(10) DEFAULT the folder emoji. It becomes VARCHAR(32) DEFAULT 'folder', and every stored emoji is mapped to its key.
-- Forward-only and safe to run twice: the UPDATE touches only rows that are not already a key, and the emoji are compared by their bytes (HEX), because under
-- utf8mb4_unicode_ci many different emoji compare as equal. The variation selector U+FE0F is removed first (a stored construction-site emoji is two code points), on the bytes (CAST AS BINARY): a text literal here has another collation than the column and MariaDB refuses the mix (error 1270, found by running the patch 2026-12-20).
-- An emoji that is not in the list (the API used to accept any 10 characters) and a NULL become 'folder'.
-- Keep the list in step with src/lib/categoryIcons.tsx and backend/src/JobHot.Application/Admin/CategoryIcons.cs (scripts/category-icons.test.mjs checks all three).

ALTER TABLE categories MODIFY COLUMN icon VARCHAR(32) DEFAULT 'folder';

UPDATE categories
SET icon = CASE HEX(REPLACE(CAST(icon AS BINARY), X'EFB88F', ''))
        WHEN 'F09F92BB' THEN 'code'
        WHEN 'F09F93A3' THEN 'megaphone'
        WHEN 'F09F8EA8' THEN 'palette'
        WHEN 'F09F92B0' THEN 'banknote'
        WHEN 'F09F8FA5' THEN 'heart-pulse'
        WHEN 'F09F939A' THEN 'book-open'
        WHEN 'F09F8F97' THEN 'hard-hat'
        WHEN 'F09F9A9A' THEN 'truck'
        WHEN 'F09F91A5' THEN 'users'
        WHEN 'F09F92BC' THEN 'briefcase'
        WHEN 'F09F939E' THEN 'phone'
        WHEN 'F09F8F9B' THEN 'landmark'
        WHEN 'F09F94AC' THEN 'microscope'
        WHEN 'E29A96' THEN 'scale'
        WHEN 'E29C88' THEN 'plane'
        WHEN 'F09F8DBD' THEN 'utensils'
        WHEN 'F09F93A6' THEN 'package'
        WHEN 'F09F8CBF' THEN 'leaf'
        WHEN 'F09F9390' THEN 'ruler'
        WHEN 'F09F8EAE' THEN 'gamepad-2'
        WHEN 'F09F9382' THEN 'folder'
        WHEN 'F09F96A5' THEN 'monitor'
        WHEN 'F09F938A' THEN 'chart-column'
        WHEN 'F09FA7AC' THEN 'dna'
        WHEN 'F09F8FA6' THEN 'building-2'
        WHEN 'F09FA7AA' THEN 'flask-conical'
        ELSE 'folder'
    END
WHERE icon IS NULL OR icon NOT REGEXP '^[a-z][a-z0-9-]*$';
