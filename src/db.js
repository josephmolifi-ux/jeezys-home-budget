// Database connection and schema (MySQL / MariaDB, as provided by Spaceship cPanel hosting)
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_POOL || 5),
  charset: 'utf8mb4',
  dateStrings: true
});

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS households (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    tier ENUM('trial','start','family','pro') NOT NULL DEFAULT 'trial',
    billing ENUM('monthly','annual') NOT NULL DEFAULT 'monthly',
    trial_ends DATE NULL,
    renews DATE NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    household_id INT UNSIGNED NOT NULL,
    email VARCHAR(190) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    pass_hash VARCHAR(100) NOT NULL,
    role ENUM('owner','member') NOT NULL DEFAULT 'member',
    must_change TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login DATETIME NULL,
    FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash CHAR(64) PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    expires_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX (expires_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS states (
    household_id INT UNSIGNED PRIMARY KEY,
    data LONGTEXT NOT NULL,
    version INT UNSIGNED NOT NULL DEFAULT 1,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS payments (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    household_id INT UNSIGNED NOT NULL,
    tier ENUM('start','family','pro') NOT NULL,
    billing ENUM('monthly','annual') NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    method VARCHAR(60) NOT NULL,
    reference VARCHAR(120) NULL,
    status ENUM('pending','paid','rejected') NOT NULL DEFAULT 'pending',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    decided_at DATETIME NULL,
    FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE,
    INDEX (status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
];

async function init() {
  for (const sql of SCHEMA) await pool.query(sql);
  await pool.query('DELETE FROM sessions WHERE expires_at < NOW()');
}

module.exports = { pool, init };
