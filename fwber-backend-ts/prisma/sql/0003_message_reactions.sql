-- 0003_message_reactions.sql
-- F4 (validation fix train, 2026-12-23): message reactions were a stub —
-- POST /api/messages/:id/react returned success and stored nothing, so the
-- reaction badge never rendered on either side. Real table, mirroring the
-- existing chatroom_message_reactions shape. Apply BEFORE the backend
-- restart that ships the implementation (house rule: SQL first).
CREATE TABLE IF NOT EXISTS `message_reactions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `message_id` bigint unsigned NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `emoji` varchar(16) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `message_reactions_unique` (`message_id`, `user_id`, `emoji`),
  KEY `message_reactions_message_id_index` (`message_id`),
  CONSTRAINT `message_reactions_message_id_foreign` FOREIGN KEY (`message_id`) REFERENCES `messages` (`id`) ON DELETE CASCADE,
  CONSTRAINT `message_reactions_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
