-- migration: 086_account_deletion.sql
-- description: 账号注销冷静期（#207）。不改 status 枚举：冷静期只看这几列，封禁状态不被覆盖。
-- depends: 001 (users)
-- reversible: ALTER TABLE users DROP COLUMN deletion_requested_at, DROP COLUMN deletion_scheduled_at, DROP COLUMN deletion_delete_content, DROP COLUMN deletion_completed_at;

ALTER TABLE users
  ADD COLUMN deletion_requested_at DATETIME DEFAULT NULL,
  ADD COLUMN deletion_scheduled_at DATETIME DEFAULT NULL,
  ADD COLUMN deletion_delete_content TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN deletion_completed_at DATETIME DEFAULT NULL,
  ADD INDEX idx_users_deletion_due (deletion_scheduled_at);
