/**
 * 隐私政策与用户协议正文（#216）。网页和 App 都读这一份，⛔ 不要在页面里另写一套。
 *
 * 写的都是代码里真实发生的事。新增一种收集、换服务商、加新权限时要同步改这里，
 * 并同步 docs/ops/release/数据收集清单.md（Play Data safety / App Privacy 按那张表填）。
 * 改了实质内容要更新 LEGAL_UPDATED，并把 services/termsAcceptance.js 的版本号一起改掉，
 * 让用户重新同意。
 */

export const LEGAL_UPDATED = '2026-12-25';
export const LEGAL_CONTACT_WECHAT = 'xmumdorm666';

const PRIVACY_ZH = {
  title: '隐私政策',
  updated: `最后更新：${LEGAL_UPDATED}`,
  sections: [
    {
      title: '1. 我们是谁',
      paragraphs: [
        'Dorm（XMUMDorm，厦马小筑）是由学生自主开发和运营的校园应用，包括手机 App 和网站 www.xmumdorm.com。我们不隶属于厦门大学马来西亚分校，也不代表学校。',
        '这份政策说明我们收集哪些信息、用来做什么、会交给谁，以及你能怎么管理它们。',
      ],
    },
    {
      title: '2. 我们收集的信息',
      bullets: [
        '账号信息：学校邮箱（@xmu.edu.my）、用户名、密码。密码只保存不可还原的哈希值。邮箱用来确认你是本校学生、发送验证码和找回密码，不会公开。',
        '个人资料：昵称、头像、学院、专业、年级等。除系统分配的 DORM ID 和等级外，都由你自己决定填不填。',
        '你发布的内容：帖子、评论、点评、图片、二手商品、跑腿任务、举报、许愿池建议，以及你留下的联系方式。',
        '私信：你和其他用户的私信内容，保存在服务器上用于收发和处理举报，不是端到端加密。',
        '交友名片：自我介绍、标签、想认识的类型和联系方式。只有你主动创建名片后才会有，联系方式只在双方互相打招呼后才让对方看到。',
        '课表、待办和日记：你导入的课表原文和解析结果、你添加的待办、你写的日记。只有你自己能在应用里看到。',
        '商城订单：收货人姓名、联系方式、宿舍楼和房间号、订单内容、付款截图。',
        '互动记录：点赞、收藏、关注、屏蔽、通知和经验值。',
        '设备和日志信息：开启推送后保存的推送标识，以及 IP 地址、浏览器或设备类型、请求时间等安全日志。',
      ],
    },
    {
      title: '3. 我们不收集的信息',
      bullets: [
        '学校系统的账号和密码。Moodle、AC、签到等页面由你在 App 内直接登录学校网站，我们不读取、不保存你的密码。',
        '从 Moodle 读到的课程、作业和截止时间只保存在你的手机上，不上传到我们的服务器。',
        '定位、通讯录、麦克风录音和摄像头画面。',
        '广告标识符。我们不接入第三方广告，也不跨应用追踪你。',
      ],
    },
    {
      title: '4. 我们怎么使用这些信息',
      bullets: [
        '提供你要用的功能，例如展示帖子、收发私信、配送订单和提醒上课。',
        '确认学生身份，处理举报，防止滥用和攻击。',
        '在你允许的情况下发送通知。你可以按类型关闭。',
        '排查故障，改进服务。',
      ],
    },
    {
      title: '5. 谁会接触到这些信息',
      paragraphs: ['我们不出售你的个人信息。只有以下情况会让其他人或服务接触到：'],
      bullets: [
        '其他用户：你公开发布的内容、公开主页、昵称和头像。万能墙对其他用户匿名，但为了处理违规，管理员在后台可以查到发布账号。',
        '商城商家：你下单时填写的收货信息、订单内容和付款截图。',
        '管理员：处理举报、违规和许愿池建议时，会看到相关内容。',
        '技术服务商：云服务器和数据库（Railway）、图片存储（Cloudflare R2）、邮件发送（Resend）、推送（Google Firebase；iOS 设备为 Apple 推送服务）。它们只按我们的需要处理数据。',
        'AI 服务商：显示翻译时，会把那段公开内容的文字发给翻译服务；你使用校园助手时，会把你的提问，以及回答所需的课表和待办发给 AI 服务。我们不会附上你的邮箱或学号。',
        '法律要求：法院或政府机关依法要求时。',
      ],
    },
    {
      title: '6. 存在哪里，存多久',
      bullets: [
        '数据保存在云服务商的服务器上，服务器可能不在马来西亚。使用本服务即表示你同意这种跨境存储。',
        '账号存在期间，我们会保留你的数据。你删除的内容会立即停止对外展示，后台可能保留一份用于处理纠纷和违规。',
        '网络传输使用 HTTPS 加密，手机上的登录凭证存放在系统的安全存储里。没有任何系统能保证绝对安全，如果发生影响你的数据泄露，我们会尽快通知你。',
      ],
    },
    {
      title: '7. 手机权限',
      bullets: [
        '照片：只在你选择图片或保存图片时使用。iPhone 上的选图页会读取相册来显示缩略图，只有你选中的图片会上传。',
        '通知：用于上课提醒、待办提醒和消息推送，可以随时在系统设置里关闭。',
        '精确闹钟（安卓）：让上课和待办提醒准时响。',
      ],
    },
    {
      title: '8. 你可以做什么',
      bullets: [
        '查看和修改：在「我的」里查看和编辑个人资料。',
        '删除内容：删除自己发布的帖子、评论和其他内容。',
        '注销账号：在「设置 → 注销账号」或网页 www.xmumdorm.com/account/delete 申请。7 天内可以恢复，到期后删除你的个人数据，并清除邮箱、学号、昵称和头像。公开内容默认匿名保留，你也可以选择一并删除。商城订单只保留商品和金额，收货信息和付款截图会清除。',
        '索取副本、更正或撤回同意：通过下方方式联系我们。撤回必要信息的同意后，可能无法继续使用相应功能。',
      ],
    },
    {
      title: '9. 未成年人',
      paragraphs: ['本服务面向在校大学生。如果你未满 18 岁，请先征得父母或监护人同意再使用。未满 18 岁的用户请不要使用交友功能。'],
    },
    {
      title: '10. 政策更新',
      paragraphs: ['政策有重大变化时，我们会在应用内通知你。页面顶部的日期是最近一次更新时间。'],
    },
    {
      title: '11. 联系我们',
      paragraphs: [`对隐私有任何问题或请求，请添加微信：${LEGAL_CONTACT_WECHAT}`],
    },
  ],
};

const PRIVACY_EN = {
  title: 'Privacy Policy',
  updated: `Last updated: ${LEGAL_UPDATED}`,
  sections: [
    {
      title: '1. Who we are',
      paragraphs: [
        'Dorm (XMUMDorm) is a campus app built and run by students. It includes the mobile app and the website www.xmumdorm.com. We are not affiliated with Xiamen University Malaysia and do not represent the university.',
        'This policy explains what we collect, why, who can access it, and how you can manage it.',
      ],
    },
    {
      title: '2. Information we collect',
      bullets: [
        'Account: your university email (@xmu.edu.my), username and password. We store only an irreversible hash of your password. Your email is used to confirm that you are a student here, to send verification codes and to reset your password. It is never public.',
        'Profile: nickname, avatar, school, major, year and similar details. Apart from your system-assigned DORM ID and level, you decide what to fill in.',
        'Content you post: posts, comments, reviews, images, marketplace items, errands, reports, wish-pool suggestions, and any contact details you include.',
        'Private messages: messages between you and other users. They are stored on our server for delivery and for handling reports, and are not end-to-end encrypted.',
        'Dating card: your introduction, tags, what you are looking for and contact details. This exists only if you create a card, and your contact details are shown to another person only after you have both said hi.',
        'Timetable, to-dos and diary: the timetable text you import and the parsed result, to-dos you add, and diary entries you write. Only you can see these in the app.',
        'Shop orders: recipient name, contact, building and room number, order details, and payment screenshots.',
        'Activity: likes, favourites, follows, blocks, notifications and experience points.',
        'Device and logs: a push identifier if you turn on push notifications, and security logs such as IP address, browser or device type, and request time.',
      ],
    },
    {
      title: '3. Information we do not collect',
      bullets: [
        'Your university system passwords. You sign in to Moodle, AC and attendance directly on the university\'s own pages inside the app. We do not read or store those passwords.',
        'Courses, assignments and deadlines read from Moodle stay on your phone and are not uploaded to our server.',
        'Location, contacts, microphone recordings or camera footage.',
        'Advertising identifiers. We do not use third-party ads or track you across apps.',
      ],
    },
    {
      title: '4. How we use it',
      bullets: [
        'To provide the features you use, such as showing posts, delivering messages and orders, and reminding you of classes.',
        'To confirm student status, handle reports, and prevent abuse and attacks.',
        'To send notifications if you allow them. You can turn them off by type.',
        'To fix problems and improve the service.',
      ],
    },
    {
      title: '5. Who can access it',
      paragraphs: ['We do not sell your personal information. Others can access it only as follows:'],
      bullets: [
        'Other users: content you post publicly, your public profile, nickname and avatar. The Wall is anonymous to other users, but administrators can look up the posting account to deal with violations.',
        'Shop merchants: the delivery details, order contents and payment screenshot for orders you place with them.',
        'Administrators: relevant content when handling reports, violations and wish-pool suggestions.',
        'Technical providers: cloud hosting and database (Railway), image storage (Cloudflare R2), email delivery (Resend), and push delivery (Google Firebase; Apple Push Notification service on iOS). They process data only as we need them to.',
        'AI providers: when a translation is shown, the text of that public content is sent to a translation service. When you use the campus assistant, your question, plus the timetable and to-dos needed to answer it, are sent to an AI service. We do not attach your email or student ID.',
        'Legal requests: when a court or authority lawfully requires it.',
      ],
    },
    {
      title: '6. Where and how long we keep it',
      bullets: [
        'Data is stored on cloud servers that may be outside Malaysia. By using the service you agree to this cross-border storage.',
        'We keep your data while your account exists. Content you delete stops being shown immediately; a copy may be kept internally to handle disputes and violations.',
        'Traffic is encrypted with HTTPS, and your sign-in credential is kept in your phone\'s secure storage. No system is perfectly secure. If a breach affects your data, we will tell you as soon as we can.',
      ],
    },
    {
      title: '7. Phone permissions',
      bullets: [
        'Photos: used only when you pick or save an image. On iPhone the picker reads your library to show thumbnails; only the pictures you select are uploaded.',
        'Notifications: used for class reminders, to-do reminders and messages. You can turn them off in system settings at any time.',
        'Exact alarms (Android): so class and to-do reminders arrive on time.',
      ],
    },
    {
      title: '8. Your choices',
      bullets: [
        'View and edit: see and edit your profile under "Me".',
        'Delete content: delete posts, comments and other content you created.',
        'Delete your account: go to Settings, then Delete account, or visit www.xmumdorm.com/account/delete. You can restore it within 7 days. After that we delete your personal data and clear your email, student ID, nickname and avatar. Public content is kept anonymously by default, or you can choose to delete it too. Shop orders keep only items and amounts; delivery details and payment screenshots are removed.',
        'Request a copy, correct data or withdraw consent: contact us as shown below. If you withdraw consent for necessary information, some features may stop working.',
      ],
    },
    {
      title: '9. Under 18',
      paragraphs: ['This service is for university students. If you are under 18, get permission from a parent or guardian before using it. Please do not use the dating feature if you are under 18.'],
    },
    {
      title: '10. Updates',
      paragraphs: ['If this policy changes in an important way, we will notify you in the app. The date at the top shows the latest update.'],
    },
    {
      title: '11. Contact',
      paragraphs: [`For any privacy question or request, contact us on WeChat: ${LEGAL_CONTACT_WECHAT}`],
    },
  ],
};

const TERMS_ZH = {
  title: '用户协议',
  updated: `最后更新：${LEGAL_UPDATED}`,
  sections: [
    {
      title: '1. 关于本服务',
      paragraphs: [
        'Dorm（XMUMDorm，厦马小筑）是由学生自主开发和运营的校园应用，不隶属于厦门大学马来西亚分校。注册、登录或使用本服务，表示你同意本协议和隐私政策。',
      ],
    },
    {
      title: '2. 账号',
      bullets: [
        '你需要用自己的学校邮箱注册，每人一个账号，不得出借、转让或冒用他人身份。',
        '请保管好密码。发现账号被他人使用时，请立即修改密码并联系我们。',
      ],
    },
    {
      title: '3. 不可以发布的内容',
      paragraphs: ['我们对违规内容和骚扰用户零容忍。你不得发布或传播：'],
      bullets: [
        '违反马来西亚法律或校规的内容。',
        '骚扰、威胁、欺凌、跟踪，或泄露他人隐私的内容。',
        '仇恨或歧视他人种族、宗教、国籍、性别、性取向或身体状况的内容。',
        '色情、血腥、暴力，或鼓励自残的内容。',
        '诈骗、垃圾广告、钓鱼链接和恶意程序。',
        '侵犯他人版权、肖像权或其他权利的内容。',
        '谣言、冒充他人或学校的内容。',
        '代考、代写等学术不端服务，以及烟酒、药物、武器等禁止交易的物品。',
      ],
    },
    {
      title: '4. 举报和处理',
      bullets: [
        '你可以举报内容，也可以屏蔽用户。我们会尽快处理，通常在 24 小时内。',
        '我们可以删除违规内容，并对账号禁言、暂停或封禁。',
        '匿名不等于免责。处理违规时，管理员可以查到匿名内容的发布账号。',
        '如果你认为处理有误，可以联系我们申诉。',
      ],
    },
    {
      title: '5. 你的内容',
      bullets: [
        '内容的权利仍然属于你，责任也由你承担。',
        '为了提供服务，你允许我们免费存储、展示、调整格式和翻译你发布的内容。你删除内容后，这项许可随之结束，法律要求保留的除外。',
      ],
    },
    {
      title: '6. 二手、跑腿和商城',
      bullets: [
        '二手和跑腿由用户之间自行约定和付款，我们不参与交易，也不提供担保。请当面验货，谨慎转账。',
        '商城商品由商家提供。订单、配送和退款由商家负责，我们会协助沟通。',
        '付款在应用外进行，上传付款截图不等于商家已确认收款。',
      ],
    },
    {
      title: '7. 交友',
      bullets: [
        '仅限年满 18 岁的用户使用。',
        '请如实填写，尊重他人。未经同意，不得公开对方的联系方式或聊天内容。',
        '见面请选择公共场所，并告诉朋友。',
      ],
    },
    {
      title: '8. 信息仅供参考',
      bullets: [
        '菜单、价格、校历、通知和指南可能有误或过时，请以学校和商家的官方信息为准。',
        '课表、作业截止和上课提醒可能因为学校系统变化、手机系统限制或断网而不准，请不要只依赖提醒。',
        '校园助手和翻译由 AI 生成，可能出错。',
      ],
    },
    {
      title: '9. 免责和责任',
      paragraphs: [
        '本服务由学生免费运营，按「现状」提供，不保证不中断或没有错误。在法律允许的范围内，对使用本服务产生的间接损失，我们不承担责任。法律规定不能排除的责任不受影响。',
      ],
    },
    {
      title: '10. 停止使用',
      paragraphs: ['你可以随时停止使用并注销账号。我们可能调整或停止部分功能，重大变化会提前通知。'],
    },
    {
      title: '11. 协议更新和适用法律',
      paragraphs: ['协议有重大变化时，我们会请你重新确认。本协议适用马来西亚法律。'],
    },
    {
      title: '12. 联系我们',
      paragraphs: [`有疑问、投诉或申诉，请添加微信：${LEGAL_CONTACT_WECHAT}`],
    },
  ],
};

const TERMS_EN = {
  title: 'Terms of Service',
  updated: `Last updated: ${LEGAL_UPDATED}`,
  sections: [
    {
      title: '1. About the service',
      paragraphs: [
        'Dorm (XMUMDorm) is a campus app built and run by students. It is not affiliated with Xiamen University Malaysia. By registering, signing in or using the service, you agree to these terms and the Privacy Policy.',
      ],
    },
    {
      title: '2. Your account',
      bullets: [
        'Register with your own university email. One account per person. Do not lend or transfer it, or pretend to be someone else.',
        'Keep your password safe. If someone else uses your account, change your password at once and contact us.',
      ],
    },
    {
      title: '3. What you must not post',
      paragraphs: ['We have zero tolerance for objectionable content and abusive users. You must not post or share:'],
      bullets: [
        'Anything that breaks Malaysian law or university rules.',
        'Harassment, threats, bullying, stalking, or other people\'s private information.',
        'Hate or discrimination based on race, religion, nationality, gender, sexual orientation or physical condition.',
        'Pornography, gore, violence, or content that encourages self-harm.',
        'Scams, spam, phishing links or malware.',
        'Content that infringes copyright, image rights or other rights.',
        'False rumours, or impersonation of a person or the university.',
        'Exam or assignment cheating services, or prohibited goods such as tobacco, alcohol, drugs and weapons.',
      ],
    },
    {
      title: '4. Reports and enforcement',
      bullets: [
        'You can report content and block users. We act as quickly as we can, usually within 24 hours.',
        'We may remove content that breaks these rules, and mute, suspend or ban accounts.',
        'Anonymous does not mean unaccountable. Administrators can look up the account behind anonymous content when handling violations.',
        'If you think we made a mistake, contact us to appeal.',
      ],
    },
    {
      title: '5. Your content',
      bullets: [
        'You keep the rights to your content, and you are responsible for it.',
        'So that we can run the service, you allow us to store, display, reformat and translate what you post, free of charge. This permission ends when you delete the content, except where the law requires us to keep it.',
      ],
    },
    {
      title: '6. Marketplace, errands and shop',
      bullets: [
        'Marketplace and errand deals are arranged and paid for between users. We are not a party to them and do not guarantee them. Check items in person and be careful with transfers.',
        'Shop products are provided by merchants, who are responsible for orders, delivery and refunds. We will help you reach them.',
        'Payment happens outside the app. Uploading a payment screenshot does not mean the merchant has confirmed payment.',
      ],
    },
    {
      title: '7. Dating',
      bullets: [
        'Only for users aged 18 or over.',
        'Be honest and respectful. Do not share another person\'s contact details or messages without their consent.',
        'Meet in public places and tell a friend.',
      ],
    },
    {
      title: '8. Information is for reference',
      bullets: [
        'Menus, prices, calendars, notices and guides may be wrong or out of date. Rely on official information from the university and merchants.',
        'Timetables, deadlines and class reminders can be wrong if university systems change, your phone restricts the app, or you are offline. Do not rely on reminders alone.',
        'The campus assistant and translations are generated by AI and can be wrong.',
      ],
    },
    {
      title: '9. Disclaimer and liability',
      paragraphs: [
        'The service is run by students free of charge and provided "as is", without a promise that it will be uninterrupted or error-free. As far as the law allows, we are not liable for indirect losses from using it. This does not affect liability that the law does not allow us to exclude.',
      ],
    },
    {
      title: '10. Leaving',
      paragraphs: ['You can stop using the service and delete your account at any time. We may change or stop features and will give notice of major changes.'],
    },
    {
      title: '11. Changes and governing law',
      paragraphs: ['If these terms change in an important way, we will ask you to agree again. These terms are governed by the laws of Malaysia.'],
    },
    {
      title: '12. Contact',
      paragraphs: [`For questions, complaints or appeals, contact us on WeChat: ${LEGAL_CONTACT_WECHAT}`],
    },
  ],
};

export const LEGAL_TEXT = {
  privacy: { zh: PRIVACY_ZH, en: PRIVACY_EN },
  terms: { zh: TERMS_ZH, en: TERMS_EN },
};

/** App 的静态页吃 Markdown；网页直接按 sections 渲染 */
export function legalMarkdown(docId, locale) {
  const doc = LEGAL_TEXT[docId][locale === 'en' ? 'en' : 'zh'];
  const parts = [`# ${doc.title}`, doc.updated];
  for (const section of doc.sections) {
    parts.push(`## ${section.title}`, ...(section.paragraphs ?? []));
    if (section.bullets) parts.push(section.bullets.map((line) => `- ${line}`).join('\n'));
  }
  return `${parts.join('\n\n')}\n`;
}
