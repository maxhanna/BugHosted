-- Generated from the SQL used by maxhanna.Server controllers and services.
-- Every statement is safe to run more than once.

CREATE TABLE IF NOT EXISTS maxhanna.`chat_ban_appeal` (
    `appeal_text` LONGTEXT NULL,
    `chat_id` INT NULL,
    `created_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `resolution` VARCHAR(255) NULL,
    `resolved_at` DATETIME NULL,
    `resolved_by` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_chat_ban_appeal_user_id` (`user_id`),
    KEY `ix_chat_ban_appeal_chat_id` (`chat_id`),
    KEY `ix_chat_ban_appeal_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`chat_bans` (
    `banned_by` INT NULL,
    `chat_id` INT NULL,
    `created_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `lifted_at` DATETIME NULL,
    `lifted_by` TEXT NULL,
    `reason` LONGTEXT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_chat_bans_user_id` (`user_id`),
    KEY `ix_chat_bans_chat_id` (`chat_id`),
    KEY `ix_chat_bans_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`chat_history_sharing` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `chat_id` INT NULL,
    `history_from` TEXT NULL,
    `share_history` TINYINT(1) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_chat_history_sharing_user_id` (`user_id`),
    KEY `ix_chat_history_sharing_chat_id` (`chat_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`chat_rooms` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `chat_id` INT NULL,
    `created_at` DATETIME NULL,
    `created_by` INT NULL,
    `description` LONGTEXT NULL,
    `icon` VARCHAR(255) NULL,
    `is_public` TINYINT(1) NULL,
    `name` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_chat_rooms_chat_id` (`chat_id`),
    KEY `ix_chat_rooms_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`chat_themes` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `chat_id` INT NULL,
    `theme` VARCHAR(255) NULL,
    `user_theme_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_chat_themes_chat_id` (`chat_id`),
    KEY `ix_chat_themes_chat_id` (`chat_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`message_files` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `file_id` INT NULL,
    `message_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_message_files_message_id_file_id` (`message_id`, `file_id`),
    KEY `ix_message_files_file_id` (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`messages` (
    `chat_id` INT NULL,
    `content` LONGTEXT NULL,
    `edit_date` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `receiver` INT NULL,
    `seen` TINYINT(1) NULL,
    `sender` INT NULL,
    `timestamp` DATETIME NULL,
    `type` VARCHAR(255) NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_messages_chat_id` (`chat_id`),
    KEY `ix_messages_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_left_chat` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `chat_id` INT NULL,
    `timestamp` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_user_left_chat_user_id` (`user_id`),
    KEY `ix_user_left_chat_chat_id` (`chat_id`),
    KEY `ix_user_left_chat_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

