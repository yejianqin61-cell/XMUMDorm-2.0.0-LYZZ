-- migration: 088_native_push_devices.sql
-- description: 原生推送设备绑定（#223，docs/specs/消息/原生推送.md §4.2）
-- depends: 001 (users)
-- reversible: DROP TABLE IF EXISTS push_devices;
-- 撤销只清令牌、保留行与版本号，防止晚到的旧请求复活绑定。

CREATE TABLE IF NOT EXISTS push_devices (
    installation_id VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id INT NOT NULL,
    platform VARCHAR(16) NOT NULL,
    token_enc TEXT NULL,
    token_hash CHAR(64) NULL,
    binding_id CHAR(32) NOT NULL,
    app_version VARCHAR(32) NOT NULL DEFAULT '',
    locale VARCHAR(16) NOT NULL DEFAULT '',
    revision BIGINT NOT NULL,
    revoked_at DATETIME NULL,
    expires_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_push_devices_token (platform, token_hash),
    KEY idx_push_devices_user (user_id),
    CONSTRAINT fk_push_devices_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
