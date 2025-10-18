-- Create database and tables for Lets Chat
CREATE DATABASE IF NOT EXISTS lets_chat CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE lets_chat;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(32) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  password VARCHAR(128),
  active TINYINT DEFAULT 1,
  last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS password VARCHAR(128);

CREATE TABLE IF NOT EXISTS messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(32),
  recipient_id VARCHAR(32),
  name VARCHAR(100),
  message TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_recipient (recipient_id),
  INDEX idx_user (user_id)
);
