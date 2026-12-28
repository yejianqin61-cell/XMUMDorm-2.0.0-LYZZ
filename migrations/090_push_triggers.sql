-- migration: 090_push_triggers.sql
-- description: 四个推送闭环（#225）：活动「提醒我」订阅、原生课前提醒去重、本机课前提醒覆盖范围
-- depends: 032_clubs.sql, 088_native_push_devices.sql
-- reversible: DROP TABLE IF EXISTS club_activity_reminders, native_class_reminder_sent; ALTER TABLE push_devices DROP COLUMN class_local_until;

CREATE TABLE IF NOT EXISTS club_activity_reminders (
    user_id INT NOT NULL,
    activity_id INT NOT NULL,
    sent_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, activity_id),
    KEY idx_activity_reminders_due (sent_at, activity_id),
    CONSTRAINT fk_activity_reminders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_activity_reminders_activity FOREIGN KEY (activity_id) REFERENCES club_activities(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS native_class_reminder_sent (
    installation_id VARCHAR(64) NOT NULL,
    meeting_id INT NOT NULL,
    remind_at_date DATE NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (installation_id, meeting_id, remind_at_date)
);

ALTER TABLE push_devices ADD COLUMN class_local_until DATETIME NULL;
