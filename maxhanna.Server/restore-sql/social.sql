-- Generated from the SQL used by maxhanna.Server controllers and services.
-- Every statement is safe to run more than once.

CREATE TABLE IF NOT EXISTS maxhanna.`comments` (
    `city` VARCHAR(255) NULL,
    `comment` LONGTEXT NULL,
    `comment_id` INT NULL,
    `country` VARCHAR(255) NULL,
    `date` DATETIME NULL,
    `file_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ip` TEXT NULL,
    `recipe_id` INT NULL,
    `story_id` INT NULL,
    `user_id` INT NULL,
    `user_profile_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_comments_user_id` (`user_id`),
    KEY `ix_comments_file_id` (`file_id`),
    KEY `ix_comments_story_id` (`story_id`),
    KEY `ix_comments_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`favourites` (
    `access_count` INT NULL,
    `created_by` INT NULL,
    `creation_date` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `image_url` VARCHAR(255) NULL,
    `last_added_date` DATETIME NULL,
    `modification_date` DATETIME NULL,
    `modified_by` TEXT NULL,
    `name` VARCHAR(255) NULL,
    `url` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`favourites_selected` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `access_count` INT NULL,
    `created_by` INT NULL,
    `creation_date` DATETIME NULL,
    `favourite_id` INT NULL,
    `image_url` VARCHAR(255) NULL,
    `last_added_date` DATETIME NULL,
    `modification_date` DATETIME NULL,
    `modified_by` TEXT NULL,
    `name` VARCHAR(255) NULL,
    `url` VARCHAR(255) NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_favourites_selected_favourite_id_user_id` (`favourite_id`, `user_id`),
    KEY `ix_favourites_selected_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`follow_notifications_sent` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `follow_id` INT NULL,
    `follow_type` VARCHAR(255) NULL,
    `notification_type` VARCHAR(255) NULL,
    `triggered_by_comment_id` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_follow_notifications_sent_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`friend_requests` (
    `created_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `receiver_id` INT NULL,
    `sender_id` INT NULL,
    `status` VARCHAR(255) NULL,
    `updated_at` DATETIME NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_friend_requests_sender_id_receiver_id` (`sender_id`, `receiver_id`),
    KEY `ix_friend_requests_created_at` (`created_at`),
    KEY `ix_friend_requests_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`friends` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `friend_id` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_friends_user_id_friend_id` (`user_id`, `friend_id`),
    KEY `ix_friends_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`globe_pings` (
    `created_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `label` TEXT NULL,
    `lat` TEXT NULL,
    `lon` TEXT NULL,
    `note` TEXT NULL,
    `photo_file_id` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_globe_pings_user_id` (`user_id`),
    KEY `ix_globe_pings_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`guest_account_counts` (
    `guest_count` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`hidden_stories` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `story_id` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_hidden_stories_user_id_story_id` (`user_id`, `story_id`),
    KEY `ix_hidden_stories_user_id` (`user_id`),
    KEY `ix_hidden_stories_story_id` (`story_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `comment` LONGTEXT NULL,
    `component` TEXT NULL,
    `timestamp` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_logs_user_id` (`user_id`),
    KEY `ix_logs_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`moderator_request` (
    `chat_id` INT NULL,
    `created_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `request_text` TEXT NULL,
    `resolution` VARCHAR(255) NULL,
    `resolved_at` DATETIME NULL,
    `resolved_by` INT NULL,
    `topic_id` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_moderator_request_user_id` (`user_id`),
    KEY `ix_moderator_request_chat_id` (`chat_id`),
    KEY `ix_moderator_request_topic_id` (`topic_id`),
    KEY `ix_moderator_request_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`moderator_roles` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `assigned_at` DATETIME NULL,
    `assigned_by` INT NULL,
    `last_seen` DATETIME NULL,
    `role` VARCHAR(255) NULL,
    `target_id` INT NULL,
    `target_type` VARCHAR(255) NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    UNIQUE KEY `uq_moderator_roles_user_id_role_target_type_target_id` (`user_id`, `role`, `target_type`, `target_id`),
    PRIMARY KEY (`id`),
    KEY `ix_moderator_roles_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`news_headlines` (
    `author` TEXT NULL,
    `content` LONGTEXT NULL,
    `description` LONGTEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `published_at` DATETIME NULL,
    `saved_at` DATETIME NULL,
    `title` VARCHAR(255) NULL,
    `url` VARCHAR(255) NULL,
    `url_to_image` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`news_headlines_count` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `count` INT NULL,
    `updated_at` DATETIME NULL,
    PRIMARY KEY (`id`),
    KEY `ix_news_headlines_count_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`news_pins` (
    `article_title` TEXT NULL,
    `article_url` VARCHAR(255) NULL,
    `created_at` DATETIME NULL,
    `description` LONGTEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `label` TEXT NULL,
    `lat` TEXT NULL,
    `location_type` VARCHAR(255) NULL,
    `lon` TEXT NULL,
    `url_to_image` TEXT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_news_pins_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`news_sentiment_score` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `article_ids` TEXT NULL,
    `negative_count` INT NULL,
    `recorded_at` DATETIME NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`notifications` (
    `chat_id` INT NULL,
    `comment_id` INT NULL,
    `date` DATETIME NULL,
    `file_id` INT NULL,
    `from_user_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_read` TINYINT(1) NULL,
    `route` TEXT NULL,
    `story_id` INT NULL,
    `text` LONGTEXT NULL,
    `user_id` INT NULL,
    `user_profile_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_notifications_user_id` (`user_id`),
    KEY `ix_notifications_file_id` (`file_id`),
    KEY `ix_notifications_chat_id` (`chat_id`),
    KEY `ix_notifications_story_id` (`story_id`),
    KEY `ix_notifications_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`password_reset` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `a1` TEXT NULL,
    `a2` TEXT NULL,
    `a3` TEXT NULL,
    `a4` TEXT NULL,
    `a5` TEXT NULL,
    `created_at` DATETIME NULL,
    `q1` TEXT NULL,
    `q2` TEXT NULL,
    `q3` TEXT NULL,
    `q4` TEXT NULL,
    `q5` TEXT NULL,
    `salt` TEXT NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_password_reset_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_password_reset_user_id` (`user_id`),
    KEY `ix_password_reset_created_at` (`created_at`),
    KEY `ix_password_reset_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`poll_votes` (
    `component_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `timestamp` DATETIME NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    `value` DECIMAL(20,8) NULL,
    UNIQUE KEY `uq_poll_votes_component_id_user_id` (`component_id`, `user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_poll_votes_user_id` (`user_id`),
    KEY `ix_poll_votes_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`post_reports` (
    `author_id` INT NULL,
    `created_at` DATETIME NULL,
    `details` LONGTEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `reason` LONGTEXT NULL,
    `reporter_id` INT NULL,
    `resolved_at` DATETIME NULL,
    `resolved_by` INT NULL,
    `status` VARCHAR(255) NULL,
    `story_id` INT NULL,
    `topic_id` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_post_reports_user_id` (`user_id`),
    KEY `ix_post_reports_story_id` (`story_id`),
    KEY `ix_post_reports_topic_id` (`topic_id`),
    KEY `ix_post_reports_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`racing_best_laps` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `best_lap` TEXT NULL,
    `lap_time` TEXT NULL,
    `player_name` VARCHAR(255) NULL,
    `track_id` INT NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_racing_best_laps_user_id_track_id` (`user_id`, `track_id`),
    PRIMARY KEY (`id`),
    KEY `ix_racing_best_laps_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`racing_player_car` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `accent_id` INT NULL,
    `accessory_id` INT NULL,
    `best_lap` TEXT NULL,
    `decal_color_id` INT NULL,
    `decal_id` INT NULL,
    `exhaust_id` INT NULL,
    `glow_id` INT NULL,
    `glow_intensity` TEXT NULL,
    `helmet_id` INT NULL,
    `money` TEXT NULL,
    `owned_parts_json` TEXT NULL,
    `player_name` VARCHAR(255) NULL,
    `rim_id` INT NULL,
    `skin_id` INT NULL,
    `spoiler_id` INT NULL,
    `tire_id` INT NULL,
    `total_earnings` TEXT NULL,
    `total_races` TEXT NULL,
    `upgrades_json` TEXT NULL,
    `user_id` INT NULL,
    `wins` TEXT NULL,
    UNIQUE KEY `uq_racing_player_car_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_racing_player_car_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`ratings` (
    `created` DATETIME NULL,
    `created_at` DATETIME NULL,
    `created_by` INT NULL,
    `description` LONGTEXT NULL,
    `external_links` TEXT NULL,
    `file_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `image_file_ids` TEXT NULL,
    `ingredients` TEXT NULL,
    `instructions` TEXT NULL,
    `last_seen` DATETIME NULL,
    `name` VARCHAR(255) NULL,
    `pass` TEXT NULL,
    `rating` INT NULL,
    `recipe_id` INT NULL,
    `search_id` INT NULL,
    `tags` TEXT NULL,
    `timestamp` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_ratings_user_id` (`user_id`),
    KEY `ix_ratings_file_id` (`file_id`),
    KEY `ix_ratings_created_at` (`created_at`),
    KEY `ix_ratings_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`reactions` (
    `comment_id` INT NULL,
    `file_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `message_id` INT NULL,
    `story_id` INT NULL,
    `timestamp` DATETIME NULL,
    `type` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_reactions_user_id` (`user_id`),
    KEY `ix_reactions_file_id` (`file_id`),
    KEY `ix_reactions_story_id` (`story_id`),
    KEY `ix_reactions_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`recipes` (
    `created_at` DATETIME NULL,
    `created_by` INT NULL,
    `description` LONGTEXT NULL,
    `external_links` TEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `image_file_ids` TEXT NULL,
    `ingredients` TEXT NULL,
    `instructions` TEXT NULL,
    `name` VARCHAR(255) NULL,
    `tags` TEXT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_recipes_user_id` (`user_id`),
    KEY `ix_recipes_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`search_queries` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `created_at` DATETIME NULL,
    `query` TEXT NULL,
    `type` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_search_queries_user_id` (`user_id`),
    KEY `ix_search_queries_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`search_results` (
    `author` TEXT NULL,
    `description` LONGTEXT NULL,
    `failed` TEXT NULL,
    `found_date` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `image_url` VARCHAR(255) NULL,
    `keywords` TEXT NULL,
    `last_crawled` TEXT NULL,
    `response_code` TEXT NULL,
    `title` VARCHAR(255) NULL,
    `url` VARCHAR(255) NULL,
    UNIQUE KEY `uq_search_results_url` (`url`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`search_results_count_cache` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `last_count` INT NULL,
    `last_counted_at` DATETIME NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`signal_intervals` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `created_at` DATETIME NULL,
    `end_time` TEXT NULL,
    `from_coin` VARCHAR(255) NULL,
    `start_time` TEXT NULL,
    `to_coin` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_signal_intervals_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`social_levels` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `level` INT NULL,
    `name` VARCHAR(255) NULL,
    `posts_required` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_social_levels_level` (`level`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`social_topic_viewers` (
    `user_id` INT NOT NULL,
    `topic_id` INT NOT NULL DEFAULT 0,
    `chat_id` INT NOT NULL DEFAULT 0,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`user_id`),
    KEY `ix_social_topic_viewers_topic` (`topic_id`, `chat_id`, `updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`stories` (
    `chat_id` INT NULL,
    `city` VARCHAR(255) NULL,
    `country` VARCHAR(255) NULL,
    `date` DATETIME NULL,
    `description` LONGTEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `image_url` VARCHAR(255) NULL,
    `metadata_url` VARCHAR(255) NULL,
    `profile_user_id` INT NULL,
    `story_text` TEXT NULL,
    `title` VARCHAR(255) NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    `visibility` TEXT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_stories_user_id` (`user_id`),
    KEY `ix_stories_chat_id` (`chat_id`),
    KEY `ix_stories_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`stories_total_count` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `total` TEXT NULL,
    `updated_at` DATETIME NULL,
    PRIMARY KEY (`id`),
    KEY `ix_stories_total_count_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`story_files` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `file_id` INT NULL,
    `story_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_story_files_story_id_file_id` (`story_id`, `file_id`),
    KEY `ix_story_files_file_id` (`file_id`),
    KEY `ix_story_files_story_id` (`story_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`story_metadata` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `description` LONGTEXT NULL,
    `image_url` VARCHAR(255) NULL,
    `metadata_url` VARCHAR(255) NULL,
    `story_id` INT NULL,
    `title` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_story_metadata_story_id` (`story_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`story_topics` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `story_id` INT NULL,
    `topic_id` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_story_topics_story_id_topic_id` (`story_id`, `topic_id`),
    KEY `ix_story_topics_user_id` (`user_id`),
    KEY `ix_story_topics_story_id` (`story_id`),
    KEY `ix_story_topics_topic_id` (`topic_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`todo_column_activations` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `column_name` VARCHAR(255) NULL,
    `todo_column_id` INT NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_todo_column_activations_todo_column_id_user_id` (`todo_column_id`, `user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_todo_column_activations_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`todo_share_invites` (
    `column_name` VARCHAR(255) NULL,
    `created_at` DATETIME NULL,
    `from_user_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `status` VARCHAR(255) NULL,
    `to_user_id` INT NULL,
    `todo_column_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_todo_share_invites_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`top_entries` (
    `category` VARCHAR(255) NULL,
    `created_at` DATETIME NULL,
    `entry` TEXT NULL,
    `file_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `img_url` VARCHAR(255) NULL,
    `text` LONGTEXT NULL,
    `updated_at` DATETIME NULL,
    `url` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_top_entries_user_id` (`user_id`),
    KEY `ix_top_entries_file_id` (`file_id`),
    KEY `ix_top_entries_created_at` (`created_at`),
    KEY `ix_top_entries_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`top_entry_votes` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `entry_id` INT NULL,
    `user_id` INT NULL,
    `vote_value` DECIMAL(20,8) NULL,
    UNIQUE KEY `uq_top_entry_votes_entry_id_user_id` (`entry_id`, `user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_top_entry_votes_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`topic_favourite` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `topic_id` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_topic_favourite_user_id_topic_id` (`user_id`, `topic_id`),
    KEY `ix_topic_favourite_user_id` (`user_id`),
    KEY `ix_topic_favourite_topic_id` (`topic_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`topic_ignored` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `topic_id` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_topic_ignored_user_id_topic_id` (`user_id`, `topic_id`),
    KEY `ix_topic_ignored_user_id` (`user_id`),
    KEY `ix_topic_ignored_topic_id` (`topic_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`topics` (
    `created_by_user_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `topic` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`tradebot_cooldowns` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `cooldown_started` TEXT NULL,
    `reason` LONGTEXT NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_tradebot_cooldowns_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_tradebot_cooldowns_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`weekly_email_sent` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `month_key` VARCHAR(255) NULL,
    `sent_date` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_weekly_email_sent_user_id_month_key` (`user_id`, `month_key`),
    PRIMARY KEY (`id`),
    KEY `ix_weekly_email_sent_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

