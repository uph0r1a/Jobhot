SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS jobhot CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

USE jobhot;

CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role ENUM('user', 'employer', 'admin') NOT NULL DEFAULT 'user',
    status ENUM('active', 'suspended') NOT NULL DEFAULT 'active',
    avatar MEDIUMTEXT DEFAULT NULL,
    company VARCHAR(200) DEFAULT NULL,
    industry VARCHAR(100) DEFAULT NULL,
    phone VARCHAR(20) DEFAULT NULL,
    dob DATE DEFAULT NULL,
    gender VARCHAR(20) DEFAULT NULL,
    address VARCHAR(200) DEFAULT NULL,
    position VARCHAR(100) DEFAULT NULL,
    experience VARCHAR(50) DEFAULT NULL,
    skills TEXT DEFAULT NULL,
    bio TEXT DEFAULT NULL,
    education VARCHAR(255) DEFAULT NULL,
    cv_data LONGTEXT DEFAULT NULL,
    cv_name VARCHAR(255) DEFAULT NULL,
    website VARCHAR(255) DEFAULT NULL,
    company_size VARCHAR(50) DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS otp_tokens (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(150) NOT NULL,
    otp VARCHAR(6) NOT NULL,
    expires_at DATETIME NOT NULL,
    used TINYINT(1) DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    icon VARCHAR(10) DEFAULT '📂',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS jobs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employer_id INT DEFAULT NULL,
    category_id INT DEFAULT NULL,
    title VARCHAR(200) NOT NULL,
    company VARCHAR(200) NOT NULL,
    logo VARCHAR(500) DEFAULT NULL,
    location VARCHAR(100) NOT NULL,
    work_type VARCHAR(50) NOT NULL,
    level VARCHAR(50) NOT NULL,
    salary VARCHAR(100) DEFAULT NULL,
    description TEXT DEFAULT NULL,
    requirements TEXT DEFAULT NULL,
    benefits TEXT DEFAULT NULL,
    responsibilities TEXT DEFAULT NULL,
    quantity INT DEFAULT NULL,
    gender VARCHAR(50) DEFAULT NULL,
    experience VARCHAR(50) DEFAULT NULL,
    company_website VARCHAR(300) DEFAULT NULL,
    company_size VARCHAR(100) DEFAULT NULL,
    company_field VARCHAR(100) DEFAULT NULL,
    company_address VARCHAR(255) DEFAULT NULL,
    company_description TEXT DEFAULT NULL,
    applicants INT DEFAULT 0,
    deadline DATE DEFAULT NULL,
    status ENUM('pending', 'active', 'closed') NOT NULL DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (employer_id) REFERENCES users(id) ON DELETE
    SET
        NULL,
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE
    SET
        NULL
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS applications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    job_id INT NOT NULL,
    user_id INT NOT NULL,
    status ENUM('new', 'reviewing', 'shortlisted', 'rejected') NOT NULL DEFAULT 'new',
    applied_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY uq_application (job_id, user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS saved_jobs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    job_id INT NOT NULL,
    user_id INT NOT NULL,
    saved_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY uq_saved (job_id, user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS site_ratings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    rating TINYINT NOT NULL,
    comment TEXT DEFAULT NULL,
    ip VARCHAR(45) DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS talent_pool (
    id VARCHAR(10) PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    position VARCHAR(100) NOT NULL,
    experience VARCHAR(50) DEFAULT NULL,
    skills TEXT DEFAULT NULL,
    location VARCHAR(100) DEFAULT NULL,
    email VARCHAR(150) DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

INSERT INTO
    categories (id, name, icon)
VALUES
    (1, 'Công nghệ thông tin', '💻'),
    (2, 'Marketing / PR', '📣'),
    (3, 'Thiết kế', '🎨'),
    (4, 'Tài chính / Kế toán', '💰'),
    (5, 'Y tế / Sức khoẻ', '🏥'),
    (6, 'Giáo dục / Đào tạo', '📚'),
    (7, 'Xây dựng', '🏗️'),
    (8, 'Logistics / Vận tải', '🚚'),
    (9, 'Nhân sự', '👥'),
    (10, 'Kinh doanh / Bán hàng', '💼'),
    (11, 'Dịch vụ khách hàng', '📞'),
    (12, 'IT & Software', '💻'),
    (13, 'Marketing', '📣'),
    (14, 'Finance', '💰'),
    (15, 'Healthcare', '🏥'),
    (16, 'Government', '🏛️');
