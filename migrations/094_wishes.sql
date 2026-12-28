-- migration: 094_wishes.sql
-- description: 许愿池：用户提交的问题反馈和功能建议，管理员后台查看处理（所有者 2026-12-25）
-- depends: 001（users 表）
-- reversible: DROP TABLE IF EXISTS wishes;

CREATE TABLE IF NOT EXISTS wishes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    kind VARCHAR(8) NOT NULL COMMENT 'bug=反馈问题 idea=提建议',
    content TEXT NOT NULL,
    images JSON NULL COMMENT '截图的对象存储 key 数组，最多 3 张',
    client VARCHAR(80) NULL COMMENT '提交时的系统和 App 版本，查问题用',
    status VARCHAR(8) NOT NULL DEFAULT 'open' COMMENT 'open=待处理 done=已处理',
    handler_id INT NULL,
    handled_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_wishes_status (status, id),
    INDEX idx_wishes_user (user_id),
    CONSTRAINT fk_wishes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='许愿池';
