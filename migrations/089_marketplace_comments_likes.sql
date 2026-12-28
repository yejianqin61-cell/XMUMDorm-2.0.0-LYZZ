-- migration: 089_marketplace_comments_likes.sql
-- description: 二手商品留言与点赞（#176）
-- depends: 026_marketplace.sql
-- reversible: DROP TABLE IF EXISTS marketplace_item_comments, marketplace_item_likes;

CREATE TABLE IF NOT EXISTS marketplace_item_comments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  item_id INT NOT NULL,
  user_id INT NOT NULL,
  content VARCHAR(500) NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  INDEX idx_market_comments_item (item_id, deleted_at, created_at),
  INDEX idx_market_comments_user (user_id)
);

CREATE TABLE IF NOT EXISTS marketplace_item_likes (
  user_id INT NOT NULL,
  item_id INT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, item_id),
  INDEX idx_market_likes_item (item_id)
);
