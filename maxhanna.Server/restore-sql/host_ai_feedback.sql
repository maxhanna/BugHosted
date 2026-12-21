-- HostAI thumb feedback. The server does not apply this file on start. Call
-- RestoreSqlSchema.EnsureCreatedAsync from Program.cs when the table is needed.
CREATE TABLE IF NOT EXISTS maxhanna.`host_ai_feedback` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` INT NOT NULL DEFAULT 0,
    `username` VARCHAR(255) NULL,
    `rating` VARCHAR(8) NOT NULL,
    `comment` LONGTEXT NULL,
    `message` LONGTEXT NULL,
    `conversation_id` VARCHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    KEY `ix_host_ai_feedback_user_id` (`user_id`),
    KEY `ix_host_ai_feedback_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
