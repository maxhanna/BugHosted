-- Generated from the SQL used by maxhanna.Server controllers and services.
-- Every statement is safe to run more than once.

CREATE TABLE IF NOT EXISTS maxhanna.`array_characters` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `character_class` TEXT NULL,
    `experience` INT NULL,
    `items_found` TEXT NULL,
    `level` INT NULL,
    `monsters_killed` TEXT NULL,
    `players_killed` TEXT NULL,
    `position` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    UNIQUE KEY `uq_array_characters_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_array_characters_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`array_characters_graveyard` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `killer_id` INT NULL,
    `timestamp` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_array_characters_graveyard_user_id` (`user_id`),
    KEY `ix_array_characters_graveyard_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`array_characters_inventory` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `experience` INT NULL,
    `file_id` INT NULL,
    `file_name` VARCHAR(255) NULL,
    `folder_path` VARCHAR(255) NULL,
    `level` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_array_characters_inventory_user_id` (`user_id`),
    KEY `ix_array_characters_inventory_file_id` (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`bones_encounter` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `aggro` TEXT NULL,
    `awarded` TINYINT(1) NULL,
    `coordsx` INT NULL,
    `coordsy` INT NULL,
    `hero_id` INT NULL,
    `hp` INT NULL,
    `last_attack` DATETIME NULL,
    `last_killed` DATETIME NULL,
    `last_moved` DATETIME NULL,
    `o_coordsx` TEXT NULL,
    `o_coordsy` TEXT NULL,
    `speed` INT NULL,
    `target_hero_id` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`bones_event` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `data` LONGTEXT NULL,
    `event` VARCHAR(255) NULL,
    `hero_id` INT NULL,
    `map` VARCHAR(255) NULL,
    `timestamp` DATETIME NULL,
    PRIMARY KEY (`id`),
    KEY `ix_bones_event_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`bones_hero` (
    `attack_dmg` INT NULL,
    `attack_speed` INT NULL,
    `color` VARCHAR(255) NULL,
    `coordsx` INT NULL,
    `coordsy` INT NULL,
    `created` DATETIME NULL,
    `crit_dmg` INT NULL,
    `crit_rate` INT NULL,
    `exp` INT NULL,
    `health` INT NULL,
    `hp` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `level` INT NULL,
    `mana` INT NULL,
    `mana_regen` INT NULL,
    `map` VARCHAR(255) NULL,
    `mask` VARCHAR(255) NULL,
    `mp` INT NULL,
    `name` VARCHAR(255) NULL,
    `power` INT NULL,
    `regen` INT NULL,
    `speed` INT NULL,
    `type` VARCHAR(255) NULL,
    `updated` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_bones_hero_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`bones_hero_inventory` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `bones_hero_id` INT NULL,
    `category` VARCHAR(255) NULL,
    `image` VARCHAR(255) NULL,
    `name` VARCHAR(255) NULL,
    `quantity` INT NULL,
    UNIQUE KEY `uq_bones_hero_inventory_bones_hero_id_name` (`bones_hero_id`, `name`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`bones_hero_party` (
    `color` VARCHAR(255) NULL,
    `exp` INT NULL,
    `hero_id` INT NULL,
    `hp` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `joined` DATETIME NULL,
    `level` INT NULL,
    `map` VARCHAR(255) NULL,
    `name` VARCHAR(255) NULL,
    `party_id` INT NULL,
    `type` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`bones_hero_selection` (
    `bones_hero_id` INT NULL,
    `created` DATETIME NULL,
    `data` LONGTEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(255) NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_bones_hero_selection_user_id_name` (`user_id`, `name`),
    PRIMARY KEY (`id`),
    KEY `ix_bones_hero_selection_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`bones_hero_skills` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `current_skill` TEXT NULL,
    `hero_id` INT NULL,
    `skill_a` TEXT NULL,
    `skill_b` TEXT NULL,
    `skill_c` TEXT NULL,
    `updated` DATETIME NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`bones_items_dropped` (
    `coordsx` INT NULL,
    `coordsy` INT NULL,
    `created` DATETIME NULL,
    `data` LONGTEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `map` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`bones_town_portal` (
    `coordsx` INT NULL,
    `coordsy` INT NULL,
    `created` DATETIME NULL,
    `creator_hero_id` INT NULL,
    `data` LONGTEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `map` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_bones_town_portal_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`d2survivors_lobby_chat` (
    `created_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `message` LONGTEXT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_d2survivors_lobby_chat_user_id` (`user_id`),
    KEY `ix_d2survivors_lobby_chat_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`d2survivors_options` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `payload` LONGTEXT NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_d2survivors_options_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_d2survivors_options_user_id` (`user_id`),
    KEY `ix_d2survivors_options_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`d2survivors_progress` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `payload` LONGTEXT NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_d2survivors_progress_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_d2survivors_progress_user_id` (`user_id`),
    KEY `ix_d2survivors_progress_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_block_changes` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `block_data` LONGTEXT NULL,
    `block_id` INT NULL,
    `changed_at` DATETIME NULL,
    `changed_by` TEXT NULL,
    `chunk_x` INT NULL,
    `chunk_z` INT NULL,
    `fluid_is_source` TINYINT(1) NULL,
    `local_x` INT NULL,
    `local_y` INT NULL,
    `local_z` INT NULL,
    `planted_at` DATETIME NULL,
    `water_level` INT NULL,
    `world_id` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_bonfires` (
    `created_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `nickname` TEXT NULL,
    `user_id` INT NULL,
    `world_id` INT NULL,
    `x` INT NULL,
    `y` INT NULL,
    `z` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_digcraft_bonfires_user_id` (`user_id`),
    KEY `ix_digcraft_bonfires_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_chest_items` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `chest_id` INT NULL,
    `item_id` INT NULL,
    `quantity` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_chests` (
    `created_at` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `item_id` INT NULL,
    `nickname` TEXT NULL,
    `quantity` INT NULL,
    `user_id` INT NULL,
    `world_id` INT NULL,
    `x` INT NULL,
    `y` INT NULL,
    `z` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_digcraft_chests_user_id` (`user_id`),
    KEY `ix_digcraft_chests_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_dropped_items` (
    `despawns_at` DATETIME NULL,
    `durability` TEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `item_id` INT NULL,
    `pos_x` INT NULL,
    `pos_y` INT NULL,
    `pos_z` INT NULL,
    `quantity` INT NULL,
    `world_id` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_equipment` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `boots` TEXT NULL,
    `boots_dur` TEXT NULL,
    `boots_dye` TEXT NULL,
    `chest` TEXT NULL,
    `chest_dur` TEXT NULL,
    `chest_dye` TEXT NULL,
    `helmet` TEXT NULL,
    `helmet_dur` TEXT NULL,
    `helmet_dye` TEXT NULL,
    `left_hand` TEXT NULL,
    `left_hand_dur` TEXT NULL,
    `legs` TEXT NULL,
    `legs_dur` TEXT NULL,
    `legs_dye` TEXT NULL,
    `player_id` INT NULL,
    `weapon` TEXT NULL,
    `weapon_dur` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_inventory` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `durability` TEXT NULL,
    `item_id` INT NULL,
    `player_id` INT NULL,
    `quantity` INT NULL,
    `slot` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_known_recipes` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `recipe_id` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_digcraft_known_recipes_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_parties` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `leader_user_id` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_digcraft_parties_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_party_invites` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `expires_at` DATETIME NULL,
    `from_user_id` INT NULL,
    `to_user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_party_members` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `party_id` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_digcraft_party_members_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_players` (
    `body_yaw` TEXT NULL,
    `color` VARCHAR(255) NULL,
    `exp` INT NULL,
    `face` TEXT NULL,
    `health` INT NULL,
    `hunger` TEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_attacking` TINYINT(1) NULL,
    `is_defending` TINYINT(1) NULL,
    `last_seen` DATETIME NULL,
    `left_hand` TEXT NULL,
    `level` INT NULL,
    `pitch` TEXT NULL,
    `pos_x` INT NULL,
    `pos_y` INT NULL,
    `pos_z` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    `world_id` INT NULL,
    `yaw` TEXT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_digcraft_players_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_user_faces` (
    `creator_user_id` INT NULL,
    `emoji` TEXT NULL,
    `grid_data` TEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_public` TINYINT(1) NULL,
    `name` VARCHAR(255) NULL,
    `palette_data` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`digcraft_worlds` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `seed` TEXT NULL,
    `spawn_x` TEXT NULL,
    `spawn_y` TEXT NULL,
    `spawn_z` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`emulation_play_time` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `created_at` DATETIME NULL,
    `duration_seconds` TEXT NULL,
    `plays` TEXT NULL,
    `rom_file_name` VARCHAR(255) NULL,
    `save_time` TEXT NULL,
    `start_time` TEXT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_emulation_play_time_user_id` (`user_id`),
    KEY `ix_emulation_play_time_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`ender_bike_wall` (
    `created_at` DATETIME NULL,
    `hero_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `level` INT NULL,
    `user_id` INT NULL,
    `x` INT NULL,
    `y` INT NULL,
    UNIQUE KEY `uq_ender_bike_wall_hero_id_x_y` (`hero_id`, `x`, `y`),
    PRIMARY KEY (`id`),
    KEY `ix_ender_bike_wall_user_id` (`user_id`),
    KEY `ix_ender_bike_wall_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`ender_event` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `data` LONGTEXT NULL,
    `event` VARCHAR(255) NULL,
    `hero_id` INT NULL,
    `level` INT NULL,
    `timestamp` DATETIME NULL,
    PRIMARY KEY (`id`),
    KEY `ix_ender_event_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`ender_hero` (
    `color` VARCHAR(255) NULL,
    `coordsx` INT NULL,
    `coordsy` INT NULL,
    `created` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `kills` TEXT NULL,
    `level` INT NULL,
    `mask` VARCHAR(255) NULL,
    `name` VARCHAR(255) NULL,
    `speed` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_ender_hero_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`ender_hero_inventory` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `category` VARCHAR(255) NULL,
    `ender_hero_id` INT NULL,
    `image` VARCHAR(255) NULL,
    `name` VARCHAR(255) NULL,
    `quantity` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`ender_hero_party` (
    `ender_hero_id_1` INT NULL,
    `ender_hero_id_2` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`ender_top_scores` (
    `created_at` DATETIME NULL,
    `hero_id` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `kills` TEXT NULL,
    `level` INT NULL,
    `score` INT NULL,
    `time_on_level_seconds` TEXT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    `walls_placed` TEXT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_ender_top_scores_user_id` (`user_id`),
    KEY `ix_ender_top_scores_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`grandtheft_garage` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `color_b` TEXT NULL,
    `color_g` TEXT NULL,
    `color_r` TEXT NULL,
    `user_id` INT NULL,
    `vehicle_type` VARCHAR(255) NULL,
    `yaw` TEXT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_grandtheft_garage_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`grandtheft_jump_scores` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `best_distance` TEXT NULL,
    `best_height` INT NULL,
    `ramp_id` INT NULL,
    `reward_total` INT NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_grandtheft_jump_scores_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_grandtheft_jump_scores_user_id` (`user_id`),
    KEY `ix_grandtheft_jump_scores_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`grandtheft_player_state` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ammo_json` TEXT NULL,
    `barber_shop` TEXT NULL,
    `busted` TEXT NULL,
    `car_speed` TEXT NULL,
    `car_yaw` TEXT NULL,
    `deaths` TEXT NULL,
    `escapes` TEXT NULL,
    `health` INT NULL,
    `kills` TEXT NULL,
    `last_seen` DATETIME NULL,
    `money` TEXT NULL,
    `money_earned` TEXT NULL,
    `money_peak` TEXT NULL,
    `pitch` TEXT NULL,
    `pos_x` INT NULL,
    `pos_y` INT NULL,
    `pos_z` INT NULL,
    `resists` TEXT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    `weapon` TEXT NULL,
    `weapons_json` TEXT NULL,
    `world_id` INT NULL,
    `worst_streak` TEXT NULL,
    `yaw` TEXT NULL,
    UNIQUE KEY `uq_grandtheft_player_state_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_grandtheft_player_state_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`marbles_forfeits` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `forfeited_at` DATETIME NULL,
    `opponent_user_id` INT NULL,
    `opponent_username` VARCHAR(255) NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_marbles_forfeits_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`marbles_scores` (
    `difficulty` VARCHAR(255) NULL,
    `duration_seconds` TEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `score` INT NULL,
    `submitted` TINYINT(1) NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_marbles_scores_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`mastermind_games` (
    `difficulty` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_finished` TINYINT(1) NULL,
    `last_updated` DATETIME NULL,
    `sequence` TEXT NULL,
    `sequence_length` TEXT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_mastermind_games_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`mastermind_guesses` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `black` TEXT NULL,
    `colors` TEXT NULL,
    `game_id` INT NULL,
    `guess_time_utc` DATETIME NULL,
    `white` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`mastermind_scores` (
    `created` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `last_seen` DATETIME NULL,
    `score` INT NULL,
    `submitted` TINYINT(1) NULL,
    `time` TEXT NULL,
    `tries` TEXT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_mastermind_scores_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_bot` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `coordsx` INT NULL,
    `coordsy` INT NULL,
    `damage_mod` INT NULL,
    `exp` INT NULL,
    `hero_id` INT NULL,
    `hp` INT NULL,
    `is_deployed` TINYINT(1) NULL,
    `level` INT NULL,
    `name` VARCHAR(255) NULL,
    `part_name` VARCHAR(255) NULL,
    `skill` TEXT NULL,
    `type` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_bot_part` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `damage_mod` INT NULL,
    `hero_id` INT NULL,
    `last_used` DATETIME NULL,
    `metabot_id` INT NULL,
    `part_name` VARCHAR(255) NULL,
    `skill` TEXT NULL,
    `type` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_bot_part_type` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `damage_mod_max` INT NULL,
    `damage_mod_min` INT NULL,
    `skill` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_encounter` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `bot_types` TEXT NULL,
    `coordsx` INT NULL,
    `coordsy` INT NULL,
    `head_part_type` VARCHAR(255) NULL,
    `hero_id` INT NULL,
    `hp` INT NULL,
    `last_killed` DATETIME NULL,
    `last_spawn` TEXT NULL,
    `left_arm_part_type` VARCHAR(255) NULL,
    `legs_part_type` VARCHAR(255) NULL,
    `level` INT NULL,
    `map` VARCHAR(255) NULL,
    `right_arm_part_type` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_encounter_bot_part` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `damage_mod` INT NULL,
    `hero_id` INT NULL,
    `part_name` VARCHAR(255) NULL,
    `skill` TEXT NULL,
    `type` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_encounter_bot_type` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `bot_name` VARCHAR(255) NULL,
    `type` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_event` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `data` LONGTEXT NULL,
    `event` VARCHAR(255) NULL,
    `hero_id` INT NULL,
    `map` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_hero` (
    `color` VARCHAR(255) NULL,
    `coordsx` INT NULL,
    `coordsy` INT NULL,
    `damage_mod` INT NULL,
    `exp` INT NULL,
    `hero_id` INT NULL,
    `hp` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_deployed` TINYINT(1) NULL,
    `level` INT NULL,
    `map` VARCHAR(255) NULL,
    `mask` VARCHAR(255) NULL,
    `name` VARCHAR(255) NULL,
    `part_name` VARCHAR(255) NULL,
    `skill` TEXT NULL,
    `speed` INT NULL,
    `type` VARCHAR(255) NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_meta_hero_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_meta_hero_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_hero_crypto` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `crypto_balance` DECIMAL(20,8) NULL,
    `hero_id` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_hero_inventory` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `category` VARCHAR(255) NULL,
    `image` VARCHAR(255) NULL,
    `meta_hero_id` INT NULL,
    `name` VARCHAR(255) NULL,
    `quantity` INT NULL,
    UNIQUE KEY `uq_meta_hero_inventory_meta_hero_id_name` (`meta_hero_id`, `name`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_hero_party` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `meta_hero_id_1` INT NULL,
    `meta_hero_id_2` INT NULL,
    `name` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`meta_hostility` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `hero_id` INT NULL,
    `hostile_hero_id` INT NULL,
    UNIQUE KEY `uq_meta_hostility_hero_id_hostile_hero_id` (`hero_id`, `hostile_hero_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`mtg_cards` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `image_uri` TEXT NULL,
    `mana_cost` TEXT NULL,
    `name` VARCHAR(255) NULL,
    `oracle_text` TEXT NULL,
    `raw_json` TEXT NULL,
    `scryfall_id` INT NULL,
    `type_line` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`space_evolves_runs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `active` TINYINT(1) NULL,
    `payload_json` LONGTEXT NULL,
    `run_id` INT NULL,
    `updated_at` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_space_evolves_runs_user_id_run_id` (`user_id`, `run_id`),
    PRIMARY KEY (`id`),
    KEY `ix_space_evolves_runs_user_id` (`user_id`),
    KEY `ix_space_evolves_runs_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`space_evolves_scores` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `created_at` DATETIME NULL,
    `payload_json` LONGTEXT NULL,
    `score` INT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    `wave` TEXT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_space_evolves_scores_user_id` (`user_id`),
    KEY `ix_space_evolves_scores_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`wordler_guess` (
    `attempt_number` INT NULL,
    `date` DATETIME NULL,
    `difficulty` VARCHAR(255) NULL,
    `guess` TEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_wordler_guess_user_id_date_difficulty` (`user_id`, `date`, `difficulty`),
    KEY `ix_wordler_guess_user_id` (`user_id`),
    KEY `ix_wordler_guess_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`wordler_pending_scores` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `difficulty` VARCHAR(255) NULL,
    `total_enter_presses` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_wordler_pending_scores_user_id_difficulty` (`user_id`, `difficulty`),
    KEY `ix_wordler_pending_scores_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`wordler_scores` (
    `attempts` INT NULL,
    `difficulty` VARCHAR(255) NULL,
    `guess_count` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `score` INT NULL,
    `submitted` TINYINT(1) NULL,
    `time` TEXT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_wordler_scores_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`wordler_solutions` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `definition` TEXT NULL,
    `difficulty` VARCHAR(255) NULL,
    `word` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`wordler_words` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `word` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

