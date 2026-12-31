-- BUG-12: the seed and old rows used a level no form can create. Safe to run twice.
UPDATE `jobs` SET `level` = 'Manager' WHERE `level` = 'Quản lý';
