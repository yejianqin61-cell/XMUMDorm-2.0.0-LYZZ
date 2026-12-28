-- migration: 091_notifications_user_time_index.sql
-- description: 信箱列表按「本人 + 时间倒序」取数（#248）
-- depends: notifications 表
-- reversible: DROP INDEX idx_notifications_user_created ON notifications;

CREATE INDEX idx_notifications_user_created ON notifications (user_id, created_at);
