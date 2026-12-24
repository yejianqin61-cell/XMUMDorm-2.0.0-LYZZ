-- migration: 093_dorm_id_six_digits.sql
-- description: DORM ID 改成随机六位数，老用户一并换号（所有者 2026-12-24）。已注销账号不动
-- depends: 079_dorm_ids.sql
-- reversible: UPDATE users u JOIN user_dorm_id_backup b ON b.user_id = u.id SET u.dorm_id = b.old_dorm_id;（回滚后备份表保留）

CREATE TABLE IF NOT EXISTS user_dorm_id_backup (
    user_id INT NOT NULL PRIMARY KEY,
    old_dorm_id VARCHAR(21) NOT NULL,
    new_dorm_id VARCHAR(21) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_dorm_backup_new (new_dorm_id)
);

-- 生产库 users 是 unicode_ci，新建的备份表可能是库默认的 0900_ai_ci：比较时显式指定
-- 撞号的行被 IGNORE 丢掉，重复三次把漏掉的补上
INSERT IGNORE INTO user_dorm_id_backup (user_id, old_dorm_id, new_dorm_id)
SELECT id, dorm_id, CAST(100000 + FLOOR(RAND() * 900000) AS CHAR) FROM users
 WHERE status <> 'deactivated' AND dorm_id NOT REGEXP '^[0-9]{6}$';
INSERT IGNORE INTO user_dorm_id_backup (user_id, old_dorm_id, new_dorm_id)
SELECT id, dorm_id, CAST(100000 + FLOOR(RAND() * 900000) AS CHAR) FROM users
 WHERE status <> 'deactivated' AND dorm_id NOT REGEXP '^[0-9]{6}$';
INSERT IGNORE INTO user_dorm_id_backup (user_id, old_dorm_id, new_dorm_id)
SELECT id, dorm_id, CAST(100000 + FLOOR(RAND() * 900000) AS CHAR) FROM users
 WHERE status <> 'deactivated' AND dorm_id NOT REGEXP '^[0-9]{6}$';

UPDATE users u
  JOIN user_dorm_id_backup b ON b.user_id = u.id
  LEFT JOIN (SELECT dorm_id FROM users) taken ON taken.dorm_id = b.new_dorm_id COLLATE utf8mb4_unicode_ci
   SET u.dorm_id = b.new_dorm_id
 WHERE u.dorm_id = b.old_dorm_id COLLATE utf8mb4_unicode_ci AND taken.dorm_id IS NULL;
