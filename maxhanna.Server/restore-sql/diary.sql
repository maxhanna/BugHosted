-- Diary entries. Each entry belongs to one user.
-- file_ids holds the attached file ids as a comma separated list ("12,15").
CREATE TABLE IF NOT EXISTS maxhanna.`diary` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` INT NULL,
    `entry` LONGTEXT NULL,
    `file_ids` TEXT NULL,
    `date` DATETIME NULL,
    `updated_at` DATETIME NULL,
    PRIMARY KEY (`id`),
    KEY `ix_diary_user_id` (`user_id`),
    KEY `ix_diary_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
