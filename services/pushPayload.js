/** 原生推送 §4.3 的逻辑载荷：FCM 与 APNs 共用，客户端还原出同一份 data。值全是字符串。 */
function payloadData(bindingId, event) {
  const data = {
    v: '1',
    event_id: String(event.eventId),
    binding_id: bindingId,
    type: event.type,
    deep_link: event.deepLink,
    target_id: String(event.targetId),
    expires_at: new Date(event.expiresAt).toISOString(),
  };
  if (event.notificationId) data.notification_id = String(event.notificationId);
  if (event.commentId) data.comment_id = String(event.commentId);
  return data;
}

/** 固定双语模板，按设备语言取 */
const localized = (event, locale) => event.body[String(locale).toLowerCase().startsWith('zh') ? 'zh' : 'en'];

module.exports = { payloadData, localized };
