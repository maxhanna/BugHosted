-- Generated from the SQL used by maxhanna.Server controllers and services.
-- Every statement is safe to run more than once.

CREATE TABLE IF NOT EXISTS maxhanna.`password_reset_tokens` (
    `created_utc` DATETIME NULL,
    `expires_utc` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `token_hash` VARCHAR(255) NULL,
    `used_utc` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_password_reset_tokens_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_about` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `birthday` VARCHAR(255) NULL,
    `currency` VARCHAR(255) NULL,
    `description` LONGTEXT NULL,
    `email` VARCHAR(255) NULL,
    `is_email_public` TINYINT(1) NULL,
    `phone` VARCHAR(255) NULL,
    `user_id` INT NULL,
    `website` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_about_user_id` (`user_id`),
    KEY `ix_user_about_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_account_lock` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `locked_at` DATETIME NULL,
    `locked_by_ip` VARCHAR(255) NULL,
    `reason` LONGTEXT NULL,
    `unlocked_at` DATETIME NULL,
    `unlocked_by` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_user_account_lock_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_appeal` (
    `appeal_text` LONGTEXT NULL,
    `created_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `resolution` VARCHAR(255) NULL,
    `resolved_at` DATETIME NULL,
    `resolved_by` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_user_appeal_user_id` (`user_id`),
    KEY `ix_user_appeal_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_blocks` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `blocked_user_id` INT NULL,
    `created_at` DATETIME NULL,
    `file_id` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_blocks_user_id_blocked_user_id` (`user_id`, `blocked_user_id`),
    KEY `ix_user_blocks_user_id` (`user_id`),
    KEY `ix_user_blocks_file_id` (`file_id`),
    KEY `ix_user_blocks_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_default_search` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `default_search` TEXT NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_user_default_search_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_user_default_search_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_display_pictures` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `file_id` INT NULL,
    `tag_background_file_id` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_display_pictures_user_id` (`user_id`),
    KEY `ix_user_display_pictures_user_id` (`user_id`),
    KEY `ix_user_display_pictures_file_id` (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_event_preferences` (
    `event_type` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_enabled` TINYINT(1) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_event_preferences_user_id_event_type` (`user_id`, `event_type`),
    KEY `ix_user_event_preferences_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_events` (
    `created_at` DATETIME NULL,
    `event_text` TEXT NULL,
    `event_type` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `reference_id` INT NULL,
    `reference_type` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_user_events_user_id` (`user_id`),
    KEY `ix_user_events_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_follows` (
    `created_at` DATETIME NULL,
    `follow_id` INT NULL,
    `follow_type` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` INT NULL,
    UNIQUE KEY `uq_user_follows_user_id_follow_id_follow_type` (`user_id`, `follow_id`, `follow_type`),
    PRIMARY KEY (`id`),
    KEY `ix_user_follows_user_id` (`user_id`),
    KEY `ix_user_follows_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_ip_address` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `city` VARCHAR(255) NULL,
    `country` VARCHAR(255) NULL,
    `location` TEXT NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_user_ip_address_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_user_ip_address_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_ip_log` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `created_at` DATETIME NULL,
    `ip_address` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_user_ip_log_user_id` (`user_id`),
    KEY `ix_user_ip_log_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_login_streaks` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `created_at` DATETIME NULL,
    `current_streak` INT NULL,
    `last_seen_date` DATETIME NULL,
    `longest_streak` INT NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_login_streaks_user_id` (`user_id`),
    KEY `ix_user_login_streaks_user_id` (`user_id`),
    KEY `ix_user_login_streaks_created_at` (`created_at`),
    KEY `ix_user_login_streaks_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_prevent_notification` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `from_user_id` INT NULL,
    `timestamp` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_prevent_notification_user_id_from_user_id` (`user_id`, `from_user_id`),
    KEY `ix_user_prevent_notification_user_id` (`user_id`),
    KEY `ix_user_prevent_notification_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_roles` (
    `assigned_at` DATETIME NULL,
    `assigned_by` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `last_seen` DATETIME NULL,
    `role` VARCHAR(255) NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_roles_user_id_role` (`user_id`, `role`),
    KEY `ix_user_roles_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_scores` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `comments` INT NULL,
    `karma` INT NULL,
    `karma_penalty` INT NULL,
    `level` INT NULL,
    `posts` INT NULL,
    `reactions_given` INT NULL,
    `reactions_received` INT NULL,
    `reports_received` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_scores_user_id` (`user_id`),
    KEY `ix_user_scores_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_sessions` (
    `created_at` DATETIME NULL,
    `expires_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ip_address` VARCHAR(255) NULL,
    `last_used_at` DATETIME NULL,
    `token` VARCHAR(255) NULL,
    `user_agent` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_user_sessions_user_id` (`user_id`),
    KEY `ix_user_sessions_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_settings` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `birthday` VARCHAR(255) NULL,
    `compactness` TEXT NULL,
    `date` DATETIME NULL,
    `description` LONGTEXT NULL,
    `digcraft_fov_distance` TEXT NULL,
    `digcraft_view_distance` TEXT NULL,
    `ghost_read` TEXT NULL,
    `last_character_color` VARCHAR(255) NULL,
    `last_character_name` VARCHAR(255) NULL,
    `mute_sounds` TEXT NULL,
    `note` TEXT NULL,
    `notifications_changed_date` DATETIME NULL,
    `notifications_enabled` TINYINT(1) NULL,
    `nsfw_enabled` TEXT NULL,
    `null` TEXT NULL,
    `page_size` INT NULL,
    `reminder` TINYINT(1) NULL,
    `show_favourites_only` TEXT NULL,
    `show_hidden_files` TEXT NULL,
    `show_posts_from` TEXT NULL,
    `social_posts_encrypted` TEXT NULL,
    `timezone` TEXT NULL,
    `type` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_settings_user_id` (`user_id`),
    KEY `ix_user_settings_user_id` (`user_id`),
    KEY `ix_user_settings_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_theme` (
    `background_color` VARCHAR(255) NULL,
    `background_image` VARCHAR(255) NULL,
    `component_background_color` VARCHAR(255) NULL,
    `font_color` VARCHAR(255) NULL,
    `font_family` VARCHAR(255) NULL,
    `font_size` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `link_color` VARCHAR(255) NULL,
    `main_highlight_color` VARCHAR(255) NULL,
    `main_highlight_color_quarter_opacity` VARCHAR(255) NULL,
    `name` VARCHAR(255) NULL,
    `secondary_component_background_color` VARCHAR(255) NULL,
    `secondary_font_color` VARCHAR(255) NULL,
    `third_font_color` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_user_theme_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_theme_selected` (
    `background_color` VARCHAR(255) NULL,
    `background_image` VARCHAR(255) NULL,
    `component_background_color` VARCHAR(255) NULL,
    `font_color` VARCHAR(255) NULL,
    `font_family` VARCHAR(255) NULL,
    `font_size` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `link_color` VARCHAR(255) NULL,
    `main_highlight_color` VARCHAR(255) NULL,
    `main_highlight_color_quarter_opacity` VARCHAR(255) NULL,
    `name` VARCHAR(255) NULL,
    `secondary_component_background_color` VARCHAR(255) NULL,
    `secondary_font_color` VARCHAR(255) NULL,
    `theme_id` INT NULL,
    `third_font_color` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_theme_selected_user_id` (`user_id`),
    KEY `ix_user_theme_selected_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_trophy` (
    `date` DATETIME NULL,
    `file_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `trophy_id` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_trophy_user_id_trophy_id` (`user_id`, `trophy_id`),
    KEY `ix_user_trophy_user_id` (`user_id`),
    KEY `ix_user_trophy_file_id` (`file_id`),
    KEY `ix_user_trophy_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_trophy_type` (
    `description` LONGTEXT NULL,
    `file_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_trophy_type_name` (`name`),
    KEY `ix_user_trophy_type_file_id` (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_unknown_ip_attempt` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `attempted_at` DATETIME NULL,
    `ip_address` VARCHAR(255) NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_user_unknown_ip_attempt_user_id_ip_address` (`user_id`, `ip_address`),
    PRIMARY KEY (`id`),
    KEY `ix_user_unknown_ip_attempt_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`users` (
    `about` LONGTEXT NULL,
    `ban_reason` TEXT NULL,
    `banned_until` DATETIME NULL,
    `birthday` VARCHAR(255) NULL,
    `city` VARCHAR(255) NULL,
    `comments` INT NULL,
    `country` VARCHAR(255) NULL,
    `created` DATETIME NULL,
    `currency` VARCHAR(255) NULL,
    `current_streak` INT NULL,
    `description` LONGTEXT NULL,
    `dp_id` INT NULL,
    `email` VARCHAR(255) NULL,
    `email_public` TINYINT(1) NULL,
    `email_verified` TINYINT(1) NULL,
    `file_name` VARCHAR(255) NULL,
    `folder_path` VARCHAR(255) NULL,
    `game` TEXT NULL,
    `guest` TINYINT(1) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_admin` TINYINT(1) NULL,
    `is_banned` TINYINT(1) NULL,
    `is_email_public` TINYINT(1) NULL,
    `is_guest` TINYINT(1) NULL,
    `is_moderator` TINYINT(1) NULL,
    `karma` INT NULL,
    `last_character_color` VARCHAR(255) NULL,
    `last_character_name` VARCHAR(255) NULL,
    `last_seen` DATETIME NULL,
    `last_seen_date` DATETIME NULL,
    `lastactivity` TEXT NULL,
    `level` INT NULL,
    `location` TEXT NULL,
    `longest_streak` INT NULL,
    `notifications_enabled` TINYINT(1) NULL,
    `pass` TEXT NULL,
    `phone` VARCHAR(255) NULL,
    `posts` INT NULL,
    `reactions_given` INT NULL,
    `reactions_received` INT NULL,
    `reports_received` INT NULL,
    `role` VARCHAR(255) NULL,
    `salt` TEXT NULL,
    `selected_theme_id` INT NULL,
    `theme_id` INT NULL,
    `updated_at` DATETIME NULL,
    `userid` TEXT NULL,
    `username` VARCHAR(255) NULL,
    `website` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_users_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;


CREATE TABLE IF NOT EXISTS maxhanna.`ip_banned` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ip_address` VARCHAR(255) NULL,
    `user_id` INT NULL,
    `banned_by` INT NULL,
    `reason` LONGTEXT NOT NULL,
    `created_at` DATETIME NULL,
    `lifted_at` DATETIME NULL,
    `lifted_by` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_ip_banned_ip_address` (`ip_address`),
    KEY `ix_ip_banned_user_id` (`user_id`),
    KEY `ix_ip_banned_lifted_at` (`lifted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`ip_blackhole` (
    `ip_address` VARCHAR(255) NOT NULL,
    `user_id` INT NULL,
    `created_by` INT NULL,
    `created_at` DATETIME NULL,
    PRIMARY KEY (`ip_address`),
    KEY `ix_ip_blackhole_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`menu` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ownership` INT NULL,
    `title` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_menu_ownership` (`ownership`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
