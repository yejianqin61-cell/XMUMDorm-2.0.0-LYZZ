-- migration: 092_push_mutes.sql
-- description: 推送按类别静音（#227）：有行即静音；站内通知不受影响
-- depends: users
-- reversible: DROP TABLE IF EXISTS push_mutes;

CREATE TABLE IF NOT EXISTS push_mutes (
    user_id INT NOT NULL,
    category VARCHAR(32) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, category),
    CONSTRAINT fk_push_mutes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
