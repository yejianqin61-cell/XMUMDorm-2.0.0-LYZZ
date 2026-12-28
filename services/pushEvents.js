/**
 * 四个推送闭环的业务触发（#225，docs/specs/消息/原生推送.md §4.4）。
 * 正文一律用固定双语模板，不带昵称、标题、内容。所有函数不抛错：推送失败不能回滚业务。
 */
const { query } = require('../database');
const nativePush = require('./nativePush');
const { createNotification } = require('./notificationService');
const { kualaLumpurCalendarParts, resolveSemesterContext } = require('../shared/config/semesters');

const DAY_MS = 24 * 60 * 60 * 1000;

const warn = (label, error) => console.warn(`[push-events] ${label}:`, error?.code || error?.message || error);

async function chatMessage({ toUserId, threadId, notificationId }) {
  try {
    await nativePush.sendToUser(toUserId, {
      eventId: `chat_${notificationId || `${threadId}_${Date.now()}`}`,
      type: 'marketplace_chat',
      deepLink: 'marketplace_thread',
      targetId: threadId,
      notificationId,
      collapseKey: `thread_${threadId}`,
      expiresAt: Date.now() + DAY_MS,
      body: { zh: '你有新消息', en: 'You have a new message' },
    });
  } catch (error) {
    warn('私信', error);
  }
}

/** 他人认领成功 → 通知发布者（站内 + 推送） */
async function errandTaken({ ownerId, takerId, errandId, title }) {
  try {
    const notificationId = await createNotification({
      userId: ownerId,
      type: 'errand_taken',
      fromUserId: takerId,
      extra: { targetType: 'errand', targetId: errandId, targetTitle: title || null, targetPath: `/about/errands/${errandId}` },
    });
    // 返回空：发给自己、被屏蔽或写入失败，一律不推
    if (!notificationId) return;
    await nativePush.sendToUser(ownerId, {
      eventId: `errand_${notificationId}`,
      type: 'errand_taken',
      deepLink: 'errand',
      targetId: errandId,
      notificationId,
      expiresAt: Date.now() + DAY_MS,
      body: { zh: '你的任务有人接单了', en: 'Someone took your errand' },
    });
  } catch (error) {
    warn('接单', error);
  }
}

/** 报名截止（= 活动结束时间）前 24 小时，只发给打开了「提醒我」且还没报名的人 */
async function runDeadlineReminders() {
  try {
    const due = await query(
      `SELECT r.user_id, r.activity_id, a.title, a.end_time
         FROM club_activity_reminders r
         JOIN club_activities a ON a.id = r.activity_id
        WHERE r.sent_at IS NULL
          AND (a.status IS NULL OR a.status <> 'ended')
          AND a.end_time > NOW() AND a.end_time <= DATE_ADD(NOW(), INTERVAL 24 HOUR)
          AND r.created_at <= DATE_SUB(a.end_time, INTERVAL 24 HOUR)
          AND NOT EXISTS (SELECT 1 FROM club_activity_registrations g
                           WHERE g.activity_id = r.activity_id AND g.user_id = r.user_id)
        LIMIT 200`
    );
    for (const row of due || []) {
      // 先占位再发，多个进程或下一轮不会重复
      const claimed = await query(
        'UPDATE club_activity_reminders SET sent_at = NOW() WHERE user_id = ? AND activity_id = ? AND sent_at IS NULL',
        [row.user_id, row.activity_id]
      );
      if (!claimed?.affectedRows) continue;
      const notificationId = await createNotification({
        userId: row.user_id,
        type: 'activity_deadline_reminder',
        extra: {
          targetType: 'club_activity',
          targetId: row.activity_id,
          targetTitle: row.title || null,
          targetPath: `/about/clubs/activity/${row.activity_id}`,
        },
      });
      await nativePush.sendToUser(row.user_id, {
        eventId: `deadline_${row.activity_id}`,
        type: 'activity_deadline_reminder',
        deepLink: 'club_activity',
        targetId: row.activity_id,
        notificationId,
        expiresAt: row.end_time,
        body: { zh: '活动即将截止报名', en: 'Registration closes soon' },
      });
    }
  } catch (error) {
    if (error?.code !== 'ER_NO_SUCH_TABLE') warn('报名截止', error);
  }
}

/**
 * 远端课前提醒：只补本机没排到的场次（本地优先）。
 * 设备没上报过覆盖范围时无法判定，不发。
 */
async function runNativeClassReminders(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const context = resolveSemesterContext(now);
  if (context.status !== 'during') return;
  const { dayOfWeek, ymd } = kualaLumpurCalendarParts(now);
  try {
    const rows = await query(
      `SELECT m.id AS meeting_id, m.start_time, c.user_id, d.installation_id, d.class_local_until
         FROM timetable_meetings m
         JOIN timetable_courses c ON c.id = m.course_id
         JOIN push_devices d ON d.user_id = c.user_id AND d.platform IN ('android', 'ios')
              AND d.revoked_at IS NULL AND d.expires_at > NOW() AND d.class_local_until IS NOT NULL
        WHERE m.day_of_week = ?
          AND (m.week_start IS NULL OR m.week_start <= ?)
          AND (m.week_end IS NULL OR m.week_end >= ?)`,
      [dayOfWeek, context.week, context.week]
    );
    for (const row of rows || []) {
      const start = new Date(`${ymd}T${String(row.start_time).slice(0, 8)}+08:00`).getTime();
      const remindAt = start - 30 * 60 * 1000;
      if (!(now.getTime() >= remindAt && now.getTime() < remindAt + 7 * 60 * 1000)) continue;
      if (start <= new Date(row.class_local_until).getTime()) continue;
      const claimed = await query(
        'INSERT IGNORE INTO native_class_reminder_sent (installation_id, meeting_id, remind_at_date) VALUES (?, ?, ?)',
        [row.installation_id, row.meeting_id, ymd]
      );
      if (!claimed?.affectedRows) continue;
      await nativePush.sendToUser(row.user_id, {
        eventId: `class_${row.meeting_id}_${ymd}`,
        type: 'class_reminder',
        deepLink: 'class_meeting',
        targetId: row.meeting_id,
        expiresAt: start,
        body: { zh: '马上要上课了', en: 'Class starts soon' },
      }, { installationId: row.installation_id });
    }
  } catch (error) {
    if (!['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(error?.code)) warn('课前', error);
  }
}

module.exports = { chatMessage, errandTaken, runDeadlineReminders, runNativeClassReminders };
