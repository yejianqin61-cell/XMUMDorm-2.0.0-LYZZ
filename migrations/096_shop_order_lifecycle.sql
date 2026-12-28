-- migration: 096_shop_order_lifecycle.sql
-- description: 商城订单付款期限、取消原因、退款状态；店铺联系方式（操作预演与不足清单 第二、三批 2026-12-26）
-- depends: 071, 072（shop_orders、shop_merchants 表）
-- reversible: ALTER TABLE shop_orders DROP INDEX idx_shop_orders_pay_by, DROP COLUMN pay_by, DROP COLUMN cancel_reason, DROP COLUMN cancelled_by, DROP COLUMN refund_status; ALTER TABLE shop_merchants DROP COLUMN contact;
-- pay_by 为 NULL = 096 之前的订单，永不自动取消
SET @shop_ddl = (SELECT IF(COUNT(*)=0, 'ALTER TABLE shop_orders ADD COLUMN pay_by DATETIME NULL COMMENT ''付款期限，校园时间 UTC+8；NULL=不自动取消'', ADD INDEX idx_shop_orders_pay_by (status, pay_by)', 'SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='shop_orders' AND COLUMN_NAME='pay_by');
PREPARE shop_stmt FROM @shop_ddl; EXECUTE shop_stmt; DEALLOCATE PREPARE shop_stmt;
SET @shop_ddl = (SELECT IF(COUNT(*)=0, 'ALTER TABLE shop_orders ADD COLUMN cancel_reason VARCHAR(200) NULL', 'SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='shop_orders' AND COLUMN_NAME='cancel_reason');
PREPARE shop_stmt FROM @shop_ddl; EXECUTE shop_stmt; DEALLOCATE PREPARE shop_stmt;
SET @shop_ddl = (SELECT IF(COUNT(*)=0, 'ALTER TABLE shop_orders ADD COLUMN cancelled_by VARCHAR(20) NULL COMMENT ''student / merchant / system''', 'SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='shop_orders' AND COLUMN_NAME='cancelled_by');
PREPARE shop_stmt FROM @shop_ddl; EXECUTE shop_stmt; DEALLOCATE PREPARE shop_stmt;
SET @shop_ddl = (SELECT IF(COUNT(*)=0, 'ALTER TABLE shop_orders ADD COLUMN refund_status VARCHAR(20) NULL COMMENT ''due 待退款 / done 已退款 / NULL 无需退款''', 'SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='shop_orders' AND COLUMN_NAME='refund_status');
PREPARE shop_stmt FROM @shop_ddl; EXECUTE shop_stmt; DEALLOCATE PREPARE shop_stmt;
SET @shop_ddl = (SELECT IF(COUNT(*)=0, 'ALTER TABLE shop_merchants ADD COLUMN contact VARCHAR(200) NULL COMMENT ''给顾客看的联系方式''', 'SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='shop_merchants' AND COLUMN_NAME='contact');
PREPARE shop_stmt FROM @shop_ddl; EXECUTE shop_stmt; DEALLOCATE PREPARE shop_stmt;
