-- One private conversation per application and hiring account. Never transfer history with a job.
CREATE TABLE IF NOT EXISTS application_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    application_id INT NOT NULL,
    employer_id INT NOT NULL,
    sender_id INT NOT NULL,
    body VARCHAR(2000) NOT NULL,
    sent_at DATETIME(6) NOT NULL,
    seen BOOLEAN NOT NULL DEFAULT FALSE,
    INDEX ix_thread (application_id, employer_id, id),
    FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
    FOREIGN KEY (employer_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
