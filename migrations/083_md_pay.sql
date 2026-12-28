-- description: MelayuDuolingo 支付 / 权益模块（md-pay）：权益、兑换码、试用、订单、免费额度。
-- depends: 无（全新表，不依赖也不修改任何已有表）
-- reversible: DROP TABLE md_free_usage, md_orders, md_trials, md_licenses, md_entitlements（五张都是新表）。
-- Additive only. 表名统一 md_ 前缀；服务运行时会用 CREATE TABLE IF NOT EXISTS 惰性建表，本文件供正式迁移使用（schema 与 services/mdPayStore.js 一致）。
-- 执行：node scripts/apply-sql-file.js migrations/083_md_pay.sql

CREATE TABLE IF NOT EXISTS md_entitlements (
  cid VARCHAR(64) NOT NULL COMMENT '用户记录 ID（64 位 hex），与站点同步 cid 同一个',
  plan VARCHAR(16) NOT NULL DEFAULT 'none' COMMENT 'none / single / monthly / semester / annual / lifetime / trial',
  scope VARCHAR(1000) NOT NULL DEFAULT '*' COMMENT 'single 档位是逗号分隔的句子 id 列表，其余是 *',
  expires_at BIGINT NOT NULL DEFAULT 0 COMMENT '毫秒时间戳，0 = 永久有效',
  code VARCHAR(64) NOT NULL DEFAULT '' COMMENT '已兑换的码（脱敏显示用）',
  source VARCHAR(16) NOT NULL DEFAULT '' COMMENT 'code / codepay / trial',
  updated_at BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (cid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='MelayuDuolingo 权益';

CREATE TABLE IF NOT EXISTS md_licenses (
  code VARCHAR(64) NOT NULL COMMENT 'MEL-(ONCE|MON|SEM|YEAR|LIFE)-XXXX-XXXX-XXXX',
  plan VARCHAR(16) NOT NULL COMMENT '码里的档位缩写：ONCE / MON / SEM / YEAR / LIFE',
  scope VARCHAR(1000) NOT NULL DEFAULT '' COMMENT 'single 码绑定的句子 id',
  grant_days INT NOT NULL DEFAULT 0 COMMENT '权益时长（天），0 = 永久',
  expires_at BIGINT NOT NULL DEFAULT 0 COMMENT '码本身的有效期，0 = 不过期',
  bound_cid VARCHAR(64) NOT NULL DEFAULT '' COMMENT '已绑定的 cid（空 = 未使用）',
  used_count INT NOT NULL DEFAULT 0,
  revoked TINYINT(1) NOT NULL DEFAULT 0,
  note VARCHAR(200) NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='MelayuDuolingo 兑换码';

CREATE TABLE IF NOT EXISTS md_trials (
  cid VARCHAR(64) NOT NULL,
  granted_at BIGINT NOT NULL DEFAULT 0,
  expires_at BIGINT NOT NULL DEFAULT 0 COMMENT '毫秒时间戳',
  PRIMARY KEY (cid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='MelayuDuolingo 试用记录（每个 cid 只能一次）';

CREATE TABLE IF NOT EXISTS md_orders (
  order_id VARCHAR(40) NOT NULL COMMENT '站内订单号（回调按 out_trade_no 反查）',
  cid VARCHAR(64) NOT NULL,
  plan VARCHAR(16) NOT NULL,
  scope VARCHAR(1000) NOT NULL DEFAULT '',
  amount DECIMAL(10,2) NOT NULL DEFAULT 0 COMMENT '实际收款金额（含唯一尾数）',
  tail INT NOT NULL DEFAULT 0 COMMENT '该单占用的金额尾数（0.01 × tail）',
  status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'pending / paid',
  channel VARCHAR(16) NOT NULL DEFAULT 'codepay',
  trade_no VARCHAR(64) NOT NULL DEFAULT '' COMMENT '平台侧交易号，对账用',
  created_at BIGINT NOT NULL DEFAULT 0,
  paid_at BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (order_id),
  KEY idx_md_orders_cid (cid),
  KEY idx_md_orders_status (status, tail)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='MelayuDuolingo 支付订单';

CREATE TABLE IF NOT EXISTS md_free_usage (
  cid VARCHAR(64) NOT NULL,
  sid VARCHAR(191) NOT NULL COMMENT '句子 id',
  used_at BIGINT NOT NULL DEFAULT 0 COMMENT '首次评分的毫秒时间戳',
  PRIMARY KEY (cid, sid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='MelayuDuolingo 每句首评免费额度';
