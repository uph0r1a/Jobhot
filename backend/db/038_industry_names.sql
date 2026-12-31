-- BUG-13: industries the old forms stored that are not category names. Safe to run twice.
UPDATE `users` SET `industry` = 'Tài chính / Kế toán' WHERE `industry` = 'Kế toán / Kiểm toán';
UPDATE `users` SET `industry` = 'Y tế / Sức khoẻ' WHERE `industry` = 'Y tế / Dược';
