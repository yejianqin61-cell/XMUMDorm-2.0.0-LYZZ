/**
 * ============================================
 * Dorm - 后端服务器入口文件
 * ============================================
 * 
 * 这个文件是整个后端服务的入口点，就像前端的 index.html 一样
 */

// 1. 引入 Express 框架
const express = require('express');

// 2. 引入 CORS 中间件
const cors = require('cors');

// 3. HTTP 头安全加固（Helmet）
const helmet = require('helmet');

// 4. Rate Limit 防刷中间件
const rateLimit = require('express-rate-limit');

// 5. 引入环境变量配置
require('dotenv').config();

// 当前是否生产环境
const IS_PROD = process.env.NODE_ENV === 'production';

// 生产环境漏配 JWT_SECRET 时直接起不来，而不是静默使用公开的默认密钥
require('./utils/jwtSecret').getJwtSecret();

// 6. 引入数据库连接
// 创建时间: 2025-01-26
// 在服务器启动时测试数据库连接
const { testConnection } = require('./database');

// 7. 引入路由文件
const authRoutes = require('./routes/auth');
const postRoutes = require('./routes/posts');
const canteenRoutes = require('./routes/canteen');
const handbookRoutes = require('./routes/handbook');
const notificationRoutes = require('./routes/notifications');
const userRoutes = require('./routes/users');
const scheduleRoutes = require('./routes/schedule');
const diaryRoutes = require('./routes/diary');
const pushRoutes = require('./routes/push');
const marketplaceRoutes = require('./routes/marketplace');
const errandsRoutes = require('./routes/errands');
const clubsRoutes = require('./routes/clubs');
const organizationsRoutes = require('./routes/organizations');
const squareRoutes = require('./routes/square');
const todosRoutes = require('./routes/todos');
const adminRoutes = require('./routes/admin');
const campusNewsRoutes = require('./services/campusNews');
const reportRoutes = require('./routes/reports');
const advertisementRoutes = require('./routes/advertisements');
const confessionRoutes = require('./routes/confessions');
const agentRoutes = require('./routes/agent');
const previewRoutes = require('./routes/preview');
const agentPersonalRoutes = require('./routes/agentPersonal');

// 8. 创建一个 Express 应用实例
const app = express();
if (process.env.STAGE2_LOCAL_ISOLATED === '1') {
  app.use(require('./scripts/stage2-local/http-boundary.cjs').localHttpBoundary);
}

// 如果部署在 Vercel / Railway 等反向代理之后，需要开启 trust proxy
// Railway 有两层：X-Forwarded-For 是「真实 IP, Railway 节点」。设成 1 会把节点当成用户，
// 一个人刷接口，同节点的同学一起被限流
app.set('trust proxy', 2);

// 放在最前面：封禁的 IP 和刷静态文件的，不进后面的处理
const trafficGuard = require('./middleware/trafficGuard');
// 先认出 Cloudflare 传来的真实 IP，后面的封禁和限流才准
app.use(require('./middleware/cloudflareOrigin').createCloudflareOrigin());
app.use(require('./services/attackAlert').createFloodWatch());
app.use(trafficGuard.createIpBlock());
if (IS_PROD) app.use(trafficGuard.createStaticLimiter());

// 9. 定义服务器端口
const PORT = process.env.PORT || 4040;

// ============================================
// 中间件配置（Middleware）
// ============================================

// 8. 使用 CORS 中间件
app.use(cors());

// 8.5 使用 Helmet 设置常见安全响应头
app.use(helmet());

// 9. 使用 JSON 解析中间件，并限制单次请求体大小，防止大包 DoS
app.use(express.json({ limit: '1mb' }));

// 10. 使用 URL 编码解析中间件，同样限制大小
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// 10.2 全局 Rate Limit（防止接口被暴力刷）
// 开发环境不限流；生产环境放宽额度（当前用户量小、并发低，避免校园 NAT 共 IP 误伤）
const apiLimiter = IS_PROD
  ? rateLimit({
      windowMs: 15 * 60 * 1000, // 15 分钟
      max: 2500, // 同一 IP 每窗口内 /api 请求上限（原 100，易在共用出口 IP 下误触）
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        status: -1,
        message: '请求过于频繁，请稍后再试'
      }
    })
  : (req, res, next) => next();

// 登录 / 注册额外再加一层限流（仍严于全站，但放宽避免 NAT 下正常用户被挡）
const authLimiter = IS_PROD
  ? rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 150,
      // 发码有自己的限流；不让刷发码的脚本占掉同学登录的次数
      skip: (req) => req.path === '/send-verification-code',
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        status: -1,
        message: '登录/注册请求过于频繁，请稍后再试'
      }
    })
  : (req, res, next) => next();

// 10.1 上传文件静态服务（2.0.0）
const path = require('path');
const fs = require('fs');
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use('/uploads', express.static(uploadsDir));

// 10.2 静态资源 public（默认图等，随代码部署，不写 .gitignore）
const publicDir = path.join(__dirname, 'public');
if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true });
}
app.use(express.static(publicDir, { maxAge: '1d' }));

// 10.3 将 Rate Limit 应用于所有 /api 开头的接口
app.use('/api', apiLimiter);

// 只读开关（READ_ONLY_MODE=1 时拒绝写请求）
app.use('/api', require('./middleware/readOnlyMode'));

// 10.4 /api 请求耗时日志（不需要断点就能定位“卡”在哪）
app.use('/api', (req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const costMs = Date.now() - start;
    const threshold = Number(process.env.LOG_SLOW_API_MS || 400);
    if (costMs >= threshold) {
      console.warn(`[slow-api] ${costMs}ms ${req.method} ${req.originalUrl} -> ${res.statusCode}`);
    }
  });
  next();
});

// ============================================
// 路由配置（Routes）
// ============================================

// 11. 根路由 - 测试服务器是否运行
app.get('/', (req, res) => {
  res.json({
    message: 'Dorm 后端服务运行正常！',
    version: '1.0.0'
  });
});

// 健康检查（供 Railway 等平台探测存活，避免误判为崩溃）
app.get('/health', (req, res) => {
  res.status(200).send('ok');
});

// 12. API 路由前缀
// 为认证接口单独挂载更严格的限流中间件
app.use('/api/auth', authLimiter, authRoutes);
// 页面要反复查结果，不能占用登录注册的限流额度（校园网共用出口 IP）
app.get('/api/captcha', (req, res) => res.json({ status: 0, data: { site_key: require('./services/captcha').captchaSiteKey() || null } }));
app.use('/api/mail-verify', require('./routes/mailVerify').createMailVerifyRouter());
app.use('/api/posts', postRoutes);
app.use('/api/canteen', canteenRoutes);
app.use('/api/handbook', handbookRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/users', userRoutes);
app.use('/api/academic-directory', require('./routes/academicDirectory'));
app.use('/api/schedule', scheduleRoutes);
app.use('/api/diary', diaryRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/marketplace', marketplaceRoutes);
app.use('/api/errands', errandsRoutes);
app.use('/api/clubs', clubsRoutes);
app.use('/api/organizations', organizationsRoutes);
app.use('/api/square', squareRoutes);
app.use('/api/todos', todosRoutes);
// Dedicated route checks current database admin status; never inherit JWT-role shortcut.
app.use('/api/admin/campus-news', campusNewsRoutes.adminRouter);
app.use('/api/campus-news', campusNewsRoutes.publicRouter);
// 学校通知邮件 → 快讯草稿（issue 232）
app.use('/api/inbound/mail-verify', require('./routes/mailVerify').createMailVerifyInbound());
app.use('/api/inbound/school-mail', require('./routes/schoolMail').createSchoolMailRouter({ news: campusNewsRoutes.service }));
app.use('/api/admin', adminRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/wishes', require('./routes/wishes'));
app.use('/api/advertisements', advertisementRoutes);
app.use('/api/confessions', confessionRoutes);
app.use('/api/agent', agentRoutes);
app.use('/internal/campus-agent/personal', agentPersonalRoutes);
app.use('/api/preview', previewRoutes);
app.use('/api/shop', require('./routes/shop'));
app.use('/api/translate', require('./routes/translate'));
app.use('/api/date', require('./routes/date'));
app.use('/api/contribute', require('./routes/contribute'));
// MelayuDuolingo 支付 / 权益模块（默认代理模式：零配置即可用，转发到上游后端）
app.use('/api/md-pay', require('./routes/mdPay'));

// ============================================
// 错误处理中间件
// ============================================

app.use((err, req, res, next) => {
  console.error('服务器错误:', err);
  res.status(err.status || 500).json({
    status: -1,
    message: err.message || '服务器内部错误',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

// ============================================
// 启动服务器
// ============================================

// 13. 监听指定端口，启动服务器
// 创建时间: 2025-01-26
// 修改: 添加数据库连接测试、排行榜每周一东八区重置
app.listen(PORT, process.env.HOST || undefined, async () => {
  console.log(`========================================`);
  console.log(`🚀 服务器已启动！`);
  console.log(`📍 地址: http://127.0.0.1:${PORT}`);
  console.log(`🌍 环境: ${process.env.NODE_ENV || 'development'}`);
  
  // 测试数据库连接
  await testConnection();
  campusNewsRoutes.startDeliveryLoop();

  // 后台定时任务（本地开发默认关闭，避免“没开页面也在狂查库”导致你觉得很卡）
  const ENABLE_JOBS = String(process.env.ENABLE_BACKGROUND_JOBS || '') === '1';
  if (ENABLE_JOBS) {
    // 排行榜：每周一 0 点东八区重置店铺/用户当周点评数
    try {
      const { resetWeeklyCounts } = require('./services/rankingStats');
      const { isMondayZeroInShanghai, nowInShanghai, shanghaiDateString } = require('./utils/timezone');
      let lastResetWeek = '';
      setInterval(async () => {
        if (!isMondayZeroInShanghai()) return;
        const sh = nowInShanghai();
        const weekKey = `${sh.getFullYear()}-${String(sh.getMonth() + 1).padStart(2, '0')}-${String(sh.getDate()).padStart(2, '0')}`;
        if (lastResetWeek === weekKey) return;
        lastResetWeek = weekKey;
        await resetWeeklyCounts();
        console.log(`[排行榜] 东八区周一 0 点已重置当周点评数 ${shanghaiDateString()}`);
      }, 60 * 1000);
    } catch (e) {
      console.warn('排行榜每周重置未启动:', e.message);
    }

    // 账号注销：冷静期到期后执行匿名化（#207）
    try {
      const { runDueDeletions } = require('./services/accountDeletion');
      const { deleteObject, isObjectStorageConfigured } = require('./services/objectStorage');
      // 只删我们自己上传的头像对象；外链与默认头像不碰
      const deleteFile = async (key) => {
        if (isObjectStorageConfigured() && /^\/?avatars\//.test(key)) await deleteObject({ key });
      };
      const tick = () => runDueDeletions({ deleteFile }).catch((e) => console.warn('[account-deletion]', e.message || e));
      setInterval(tick, 60 * 60 * 1000);
      tick();
    } catch (e) {
      console.warn('账号注销任务未启动:', e.message);
    }

    // 商城：超过付款期限还没上传截图的订单，自动取消并退回库存
    try {
      const { runUnpaidExpiry } = require('./services/shopNotify');
      setInterval(runUnpaidExpiry, 60 * 1000);
    } catch (e) {
      console.warn('商城订单过期任务未启动:', e.message);
    }

    // Web Push：课前约 30 分钟提醒（吉隆坡时间，周次由 shared/config/semesters.js 自动跟进）
    try {
      const { runClassReminderTick } = require('./services/classReminderPush');
      setInterval(() => {
        runClassReminderTick().catch((e) => console.warn('[class-reminder]', e.message || e));
      }, 60 * 1000);
      runClassReminderTick().catch(() => {});
      // 原生推送的两个定时闭环（#225）：课前、活动报名截止
      const pushEvents = require('./services/pushEvents');
      setInterval(() => {
        pushEvents.runNativeClassReminders();
        pushEvents.runDeadlineReminders();
      }, 60 * 1000);
    } catch (e) {
      console.warn('上课提醒任务未启动:', e.message);
    }
  } else {
    console.log('[jobs] ENABLE_BACKGROUND_JOBS!=1，本地已跳过后台定时任务');
  }

  console.log(`========================================`);
});

