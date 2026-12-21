-- migration: 087_user_blocks.sql
-- description: 全局屏蔽用户（#210），并回填交友拉黑 date_blocks
-- depends: 001 (users), 082 (date_blocks)
-- reversible: DROP TABLE IF EXISTS user_blocks;

CREATE TABLE IF NOT EXISTS user_blocks (
    blocker_id INT NOT NULL,
    blocked_id INT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (blocker_id, blocked_id),
    KEY idx_user_blocks_blocked (blocked_id),
    CONSTRAINT fk_user_blocks_blocker FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_user_blocks_blocked FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
);

INSERT IGNORE INTO user_blocks (blocker_id, blocked_id, created_at)
SELECT user_id, blocked_user_id, created_at FROM date_blocks;
