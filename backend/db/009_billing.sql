-- FEAT-20 / MIG-09: employer plans and featured placements, in MariaDB with the rest of the data (this replaces the separate Node + PostgreSQL billing service).
-- An order is one prepaid, non-renewing plan; a placement is one credit spent on one job. Idempotent like every patch in this folder.
CREATE TABLE IF NOT EXISTS billing_orders (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id INT NOT NULL,
    plan VARCHAR(20) NOT NULL,
    months TINYINT UNSIGNED NOT NULL,
    amount BIGINT NOT NULL,
    session_id VARCHAR(255) NULL,
    paid_at DATETIME(6) NULL,
    expires_at DATETIME(6) NULL,
    created_at DATETIME(6) NOT NULL,
    UNIQUE KEY uq_billing_orders_session (session_id),
    INDEX ix_billing_orders_user (user_id, paid_at),
    CONSTRAINT ck_billing_orders_plan CHECK (plan IN ('Pro', 'Business')),
    CONSTRAINT ck_billing_orders_months CHECK (months IN (1, 12)),
    CONSTRAINT fk_billing_orders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- seq numbers the credits of one order 1, 2, 3 ...; UNIQUE (order_id, seq) is what stops two simultaneous requests from spending the same credit.
CREATE TABLE IF NOT EXISTS billing_features (
    id INT AUTO_INCREMENT PRIMARY KEY,
    order_id CHAR(36) NOT NULL,
    seq INT NOT NULL,
    job_id INT NOT NULL,
    expires_at DATETIME(6) NOT NULL,
    created_at DATETIME(6) NOT NULL,
    UNIQUE KEY uq_billing_features_seq (order_id, seq),
    INDEX ix_billing_features_job (job_id, expires_at),
    CONSTRAINT fk_billing_features_order FOREIGN KEY (order_id) REFERENCES billing_orders(id) ON DELETE CASCADE,
    CONSTRAINT fk_billing_features_job FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
