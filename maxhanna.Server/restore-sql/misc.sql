-- Generated from the SQL used by maxhanna.Server controllers and services.
-- Every statement is safe to run more than once.

CREATE TABLE IF NOT EXISTS maxhanna.`calendar` (
    `date` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `link` TEXT NULL,
    `note` TEXT NULL,
    `ownership` INT NULL,
    `reminder` TINYINT(1) NULL,
    `type` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_calendar_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`calendar_feed_tokens` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `created_utc` DATETIME NULL,
    `revoked_utc` DATETIME NULL,
    `token_hash` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_calendar_feed_tokens_user_id` (`user_id`),
    KEY `ix_calendar_feed_tokens_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`calendar_notifications_sent` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `calendar_date` DATETIME NULL,
    `calendar_text` TEXT NULL,
    `notification_sent` TEXT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_calendar_notifications_sent_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`contacts` (
    `address` LONGTEXT NULL,
    `birthday` VARCHAR(255) NULL,
    `contact_user_id` INT NULL,
    `email` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(255) NULL,
    `notes` LONGTEXT NULL,
    `phone` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_contacts_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`flight_cache_v2` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `callsign` VARCHAR(255) NULL,
    `fetched_at` DATETIME NULL,
    `states` TEXT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_flight_cache_v2_callsign` (`callsign`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`flight_schedule_cache` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `callsign` VARCHAR(255) NULL,
    `fetched_at` DATETIME NULL,
    `schedule` LONGTEXT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_flight_schedule_cache_callsign` (`callsign`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`flight_tracked` (
    `callsign` VARCHAR(255) NULL,
    `created_at` DATETIME NULL,
    `dest_lat` TEXT NULL,
    `dest_lon` TEXT NULL,
    `destination` TEXT NULL,
    `enabled` TINYINT(1) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `label` TEXT NULL,
    `origin` TEXT NULL,
    `origin_lat` TEXT NULL,
    `origin_lon` TEXT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_flight_tracked_user_id` (`user_id`),
    KEY `ix_flight_tracked_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`movie_playlist_entries` (
    `date` DATETIME NULL,
    `date_added` TEXT NULL,
    `file_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ownership` INT NULL,
    `playlist_id` INT NULL,
    `sort_order` INT NULL,
    `todo` TEXT NULL,
    `todo_id` INT NULL,
    `type` VARCHAR(255) NULL,
    `url` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_movie_playlist_entries_file_id` (`file_id`),
    KEY `ix_movie_playlist_entries_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`movie_playlists` (
    `date` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_movie_playlists_user_id` (`user_id`),
    KEY `ix_movie_playlists_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`music_playlist_entries` (
    `date` DATETIME NULL,
    `date_added` TEXT NULL,
    `file_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ownership` INT NULL,
    `playlist_id` INT NULL,
    `sort_order` INT NULL,
    `todo` TEXT NULL,
    `todo_id` INT NULL,
    `type` VARCHAR(255) NULL,
    `url` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_music_playlist_entries_user_id` (`user_id`),
    KEY `ix_music_playlist_entries_file_id` (`file_id`),
    KEY `ix_music_playlist_entries_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`music_playlists` (
    `date` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_public` TINYINT(1) NULL,
    `name` VARCHAR(255) NULL,
    `share_token` VARCHAR(255) NULL,
    `shared_with` TEXT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_music_playlists_user_id` (`user_id`),
    KEY `ix_music_playlists_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`notepad` (
    `date` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `note` TEXT NULL,
    `ownership` INT NULL,
    `file_ids` TEXT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_notepad_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`plant_analysis_cache` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `analysis_type` VARCHAR(255) NULL,
    `file_id` INT NULL,
    `plant_id` INT NULL,
    `result` LONGTEXT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_plant_analysis_cache_file_id` (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`plant_photos` (
    `access_count` INT NULL,
    `created_at` DATETIME NULL,
    `duration` INT NULL,
    `file_id` INT NULL,
    `file_name` VARCHAR(255) NULL,
    `file_size` INT NULL,
    `file_type` VARCHAR(255) NULL,
    `folder_path` VARCHAR(255) NULL,
    `given_file_name` VARCHAR(255) NULL,
    `height` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_folder` TINYINT(1) NULL,
    `last_access` DATETIME NULL,
    `last_updated` DATETIME NULL,
    `last_watered` TEXT NULL,
    `location` TEXT NULL,
    `name` VARCHAR(255) NULL,
    `notes` LONGTEXT NULL,
    `plant_id` INT NULL,
    `species` TEXT NULL,
    `suggested_water_hours` TEXT NULL,
    `updated_at` DATETIME NULL,
    `upload_date` DATETIME NULL,
    `user_id` INT NULL,
    `width` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_plant_photos_user_id` (`user_id`),
    KEY `ix_plant_photos_file_id` (`file_id`),
    KEY `ix_plant_photos_created_at` (`created_at`),
    KEY `ix_plant_photos_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`todo` (
    `date` DATETIME NULL,
    `file_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ownership` INT NULL,
    `todo` TEXT NULL,
    `type` VARCHAR(255) NULL,
    `url` VARCHAR(255) NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_todo_file_id` (`file_id`),
    KEY `ix_todo_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`todo_columns` (
    `column_name` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `shared_with` TEXT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_todo_columns_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_plants` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `created_at` DATETIME NULL,
    `last_watered` TEXT NULL,
    `location` TEXT NULL,
    `name` VARCHAR(255) NULL,
    `notes` LONGTEXT NULL,
    `species` TEXT NULL,
    `suggested_water_hours` TEXT NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_user_plants_user_id` (`user_id`),
    KEY `ix_user_plants_created_at` (`created_at`),
    KEY `ix_user_plants_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_weather_forecast` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `location` TEXT NULL,
    `timestamp` DATETIME NULL,
    `weather_data` LONGTEXT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_user_weather_forecast_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`weather_location` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `city` VARCHAR(255) NULL,
    `country` VARCHAR(255) NULL,
    `location` TEXT NULL,
    `ownership` INT NULL,
    UNIQUE KEY `uq_weather_location_ownership` (`ownership`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

