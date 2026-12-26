-- migration: 095_shop_slot_order_window.sql
-- description: 配送时段拆出独立的「开始接单」时间；截单时间沿用 shop_slots.cutoff_at（商家反馈 2026-12-26）
-- depends: 071, 074（shop_slots 表与 delivery_start / delivery_end）
-- reversible: ALTER TABLE shop_slots DROP COLUMN order_open_at;
-- NULL = 095 之前建的时段：即刻起接单，直到配送时段结束
SET @shop_ddl = (SELECT IF(COUNT(*)=0, 'ALTER TABLE shop_slots ADD COLUMN order_open_at DATETIME NULL COMMENT ''开始接单，校园时间 UTC+8；NULL=旧时段''', 'SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='shop_slots' AND COLUMN_NAME='order_open_at');
PREPARE shop_stmt FROM @shop_ddl; EXECUTE shop_stmt; DEALLOCATE PREPARE shop_stmt;
