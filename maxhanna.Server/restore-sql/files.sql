-- Generated from the SQL used by maxhanna.Server controllers and services.
-- Every statement is safe to run more than once.

CREATE TABLE IF NOT EXISTS maxhanna.`book_library` (
    `access_count` INT NULL,
    `author` TEXT NULL,
    `cover_file_id` INT NULL,
    `created_at` DATETIME NULL,
    `description` LONGTEXT NULL,
    `file_id` INT NULL,
    `file_name` VARCHAR(255) NULL,
    `file_size` INT NULL,
    `file_type` VARCHAR(255) NULL,
    `folder_path` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_public` TINYINT(1) NULL,
    `shared_with` TEXT NULL,
    `title` VARCHAR(255) NULL,
    `updated_at` DATETIME NULL,
    `upload_date` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_book_library_user_id_file_id` (`user_id`, `file_id`),
    PRIMARY KEY (`id`),
    KEY `ix_book_library_user_id` (`user_id`),
    KEY `ix_book_library_file_id` (`file_id`),
    KEY `ix_book_library_created_at` (`created_at`),
    KEY `ix_book_library_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`book_reading_progress` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `file_id` INT NULL,
    `page` INT NULL,
    `position` TEXT NULL,
    `scroll_ratio` DECIMAL(20,8) NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_book_reading_progress_user_id_file_id` (`user_id`, `file_id`),
    PRIMARY KEY (`id`),
    KEY `ix_book_reading_progress_user_id` (`user_id`),
    KEY `ix_book_reading_progress_file_id` (`file_id`),
    KEY `ix_book_reading_progress_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`comment_files` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `comment_id` INT NULL,
    `file_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_comment_files_comment_id_file_id` (`comment_id`, `file_id`),
    KEY `ix_comment_files_file_id` (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`file_access` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `access_count` INT NULL,
    `file_id` INT NULL,
    `last_access` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_file_access_user_id_file_id` (`user_id`, `file_id`),
    PRIMARY KEY (`id`),
    KEY `ix_file_access_user_id` (`user_id`),
    KEY `ix_file_access_file_id` (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`file_favourites` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `access_count` INT NULL,
    `description` LONGTEXT NULL,
    `file_id` INT NULL,
    `file_name` VARCHAR(255) NULL,
    `file_size` INT NULL,
    `file_type` VARCHAR(255) NULL,
    `folder_path` VARCHAR(255) NULL,
    `given_file_name` VARCHAR(255) NULL,
    `height` INT NULL,
    `is_folder` TINYINT(1) NULL,
    `is_public` TINYINT(1) NULL,
    `last_access` DATETIME NULL,
    `last_updated_by_user_id` INT NULL,
    `notes` LONGTEXT NULL,
    `shared_with` TEXT NULL,
    `shared_with_json` TEXT NULL,
    `upload_date` DATETIME NULL,
    `user_id` INT NULL,
    `width` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_file_favourites_user_id_file_id` (`user_id`, `file_id`),
    KEY `ix_file_favourites_user_id` (`user_id`),
    KEY `ix_file_favourites_file_id` (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`file_topics` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `file_id` INT NULL,
    `topic` TEXT NULL,
    `topic_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_file_topics_file_id_topic_id` (`file_id`, `topic_id`),
    KEY `ix_file_topics_file_id` (`file_id`),
    KEY `ix_file_topics_topic_id` (`topic_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`file_ai_topic_analysis` (
    `file_id` INT NOT NULL,
    `analyzed_at` DATETIME NOT NULL,
    PRIMARY KEY (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`file_uploads` (
    `access_count` INT NULL,
    `description` LONGTEXT NULL,
    `directory` TEXT NULL,
    `duration` INT NULL,
    `file_name` VARCHAR(255) NULL,
    `file_size` INT NULL,
    `file_type` VARCHAR(255) NULL,
    `folder_path` VARCHAR(255) NULL,
    `given_file_name` VARCHAR(255) NULL,
    `height` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_folder` TINYINT(1) NULL,
    `is_public` TINYINT(1) NULL,
    `last_access` DATETIME NULL,
    `last_updated` DATETIME NULL,
    `last_updated_by_user_id` INT NULL,
    `notes` LONGTEXT NULL,
    `shared_with` TEXT NULL,
    `shared_with_json` TEXT NULL,
    `upload_date` DATETIME NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    `width` INT NULL,
    UNIQUE KEY `uq_file_uploads_user_id_file_name_folder_path` (`user_id`, `file_name`, `folder_path`),
    PRIMARY KEY (`id`),
    KEY `ix_file_uploads_user_id` (`user_id`),
    KEY `ix_file_uploads_folder_last_access` (`folder_path`, `last_access`),
    KEY `ix_file_uploads_folder_upload_date` (`folder_path`, `upload_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`hidden_files` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `file_id` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_hidden_files_user_id_file_id` (`user_id`, `file_id`),
    KEY `ix_hidden_files_user_id` (`user_id`),
    KEY `ix_hidden_files_file_id` (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`rom_igdb_enrichment` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `artworks_json` TEXT NULL,
    `cover_url` VARCHAR(255) NULL,
    `error` LONGTEXT NULL,
    `fetched_at` DATETIME NULL,
    `file_id` INT NULL,
    `file_name` VARCHAR(255) NULL,
    `first_release_date` DATETIME NULL,
    `genres_json` TEXT NULL,
    `given_file_name` VARCHAR(255) NULL,
    `igdb_game_id` INT NULL,
    `igdb_name` VARCHAR(255) NULL,
    `match_score` INT NULL,
    `platforms_json` TEXT NULL,
    `raw_json` TEXT NULL,
    `reset_votes` INT NULL,
    `rom_file_name` VARCHAR(255) NULL,
    `rom_title_guess` TEXT NULL,
    `screenshots_json` TEXT NULL,
    `status` VARCHAR(255) NULL,
    `summary` LONGTEXT NULL,
    `total_rating` TEXT NULL,
    `total_rating_count` INT NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    `videos_json` TEXT NULL,
    UNIQUE KEY `uq_rom_igdb_enrichment_file_id` (`file_id`),
    PRIMARY KEY (`id`),
    KEY `ix_rom_igdb_enrichment_user_id` (`user_id`),
    KEY `ix_rom_igdb_enrichment_file_id` (`file_id`),
    KEY `ix_rom_igdb_enrichment_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`rom_share_requests` (
    `created_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `rom_file_id` INT NULL,
    `rom_file_name` VARCHAR(255) NULL,
    `sharer_user_id` INT NULL,
    `target_user_id` INT NULL,
    UNIQUE KEY `uq_rom_share_requests_rom_file_id_sharer_user_id_target_user_id` (`rom_file_id`, `sharer_user_id`, `target_user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_rom_share_requests_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`rom_system_overrides` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `file_id` INT NULL,
    `system_core` TEXT NULL,
    `updated_at` DATETIME NULL,
    PRIMARY KEY (`id`),
    KEY `ix_rom_system_overrides_file_id` (`file_id`),
    KEY `ix_rom_system_overrides_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`rom_user_preferred_cores` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `core` TEXT NULL,
    `file_id` INT NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_rom_user_preferred_cores_user_id_file_id` (`user_id`, `file_id`),
    PRIMARY KEY (`id`),
    KEY `ix_rom_user_preferred_cores_user_id` (`user_id`),
    KEY `ix_rom_user_preferred_cores_file_id` (`file_id`),
    KEY `ix_rom_user_preferred_cores_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

