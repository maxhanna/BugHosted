-- Generated from the SQL used by maxhanna.Server controllers and services.
-- Every statement is safe to run more than once.

CREATE TABLE IF NOT EXISTS maxhanna.`weaver_benchmark_data` (
    `benchmark_name` VARCHAR(255) NULL,
    `cpu` TEXT NULL,
    `date` DATETIME NULL,
    `duration` INT NULL,
    `gpu` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `model` VARCHAR(255) NULL,
    `os` VARCHAR(255) NULL,
    `ram` TEXT NULL,
    `score` INT NULL,
    `status` VARCHAR(255) NULL,
    `steps` TEXT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_weaver_benchmark_data_user_id` (`user_id`),
    KEY `ix_weaver_benchmark_data_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`weaver_feedback` (
    `card_id` INT NULL,
    `card_text` LONGTEXT NULL,
    `created_at` DATETIME NULL,
    `files_edited` LONGTEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `message` LONGTEXT NULL,
    `plan_summary` LONGTEXT NULL,
    `replied_at` DATETIME NULL,
    `replied_by` TEXT NULL,
    `reply` LONGTEXT NULL,
    `resolved_at` DATETIME NULL,
    `resolved_by` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_weaver_feedback_user_id` (`user_id`),
    KEY `ix_weaver_feedback_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`weaver_file_edit` (
    `client_id` INT NULL,
    `content` LONGTEXT NULL,
    `created_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `path` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_weaver_file_edit_user_id` (`user_id`),
    KEY `ix_weaver_file_edit_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`weaver_file_hints` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `hints` LONGTEXT NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_weaver_file_hints_user_id` (`user_id`),
    KEY `ix_weaver_file_hints_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`weaver_file_request` (
    `client_id` INT NULL,
    `content` LONGTEXT NULL,
    `created_at` DATETIME NULL,
    `fulfilled_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `path` VARCHAR(255) NULL,
    `result` LONGTEXT NULL,
    `status` VARCHAR(255) NULL,
    `type` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_weaver_file_request_user_id` (`user_id`),
    KEY `ix_weaver_file_request_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`weaver_heartbeat` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `client_id` INT NULL,
    `kanban_data` LONGTEXT NULL,
    `last_heartbeat` DATETIME NULL,
    `remote_ip` VARCHAR(255) NULL,
    `status` VARCHAR(255) NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    `weaver_address` VARCHAR(255) NULL,
    UNIQUE KEY `uq_weaver_heartbeat_client_id` (`client_id`),
    PRIMARY KEY (`id`),
    KEY `ix_weaver_heartbeat_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`weaver_remote_command` (
    `command` LONGTEXT NULL,
    `created_at` DATETIME NULL,
    `executed_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `params` LONGTEXT NULL,
    `result` LONGTEXT NULL,
    `status` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_weaver_remote_command_user_id` (`user_id`),
    KEY `ix_weaver_remote_command_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`weaver_settings` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `settings_data` LONGTEXT NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_weaver_settings_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_weaver_settings_user_id` (`user_id`),
    KEY `ix_weaver_settings_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

