-- Generated from the SQL used by maxhanna.Server controllers and services.
-- Every statement is safe to run more than once.

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_attacks_sent` (
    `battlecruiser_total` INT NULL,
    `destination_coords_x` INT NULL,
    `destination_coords_y` INT NULL,
    `destination_user_id` INT NULL,
    `duration` INT NULL,
    `glitcher_total` INT NULL,
    `goliath_total` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `marine_total` INT NULL,
    `origin_coords_x` INT NULL,
    `origin_coords_y` INT NULL,
    `origin_user_id` INT NULL,
    `scout_total` INT NULL,
    `siege_tank_total` INT NULL,
    `timestamp` DATETIME NULL,
    `wraith_total` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_nexus_attacks_sent_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_base_upgrade_stats` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `building_level` INT NULL,
    `building_type` VARCHAR(255) NULL,
    `cost` INT NULL,
    `duration` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_base_upgrades` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `command_center_upgraded` DATETIME NULL,
    `coords_x` INT NULL,
    `coords_y` INT NULL,
    `engineering_bay_upgraded` DATETIME NULL,
    `factory_upgraded` DATETIME NULL,
    `mines_upgraded` DATETIME NULL,
    `starport_upgraded` DATETIME NULL,
    `supply_depot_upgraded` DATETIME NULL,
    `warehouse_upgraded` DATETIME NULL,
    UNIQUE KEY `uq_nexus_base_upgrades_coords_x_coords_y` (`coords_x`, `coords_y`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_bases` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `base_name` VARCHAR(255) NULL,
    `command_center_level` INT NULL,
    `command_center_upgraded` DATETIME NULL,
    `conquered` TINYINT(1) NULL,
    `coords_x` INT NULL,
    `coords_y` INT NULL,
    `engineering_bay_level` INT NULL,
    `engineering_bay_upgraded` DATETIME NULL,
    `factory_level` INT NULL,
    `factory_upgraded` DATETIME NULL,
    `file_id` INT NULL,
    `gold` INT NULL,
    `mines_level` INT NULL,
    `mines_upgraded` DATETIME NULL,
    `scout_level` INT NULL,
    `starport_level` INT NULL,
    `starport_upgraded` DATETIME NULL,
    `supply` INT NULL,
    `supply_depot_level` INT NULL,
    `supply_depot_upgraded` DATETIME NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    `warehouse_level` INT NULL,
    `warehouse_upgraded` DATETIME NULL,
    UNIQUE KEY `uq_nexus_bases_coords_x_coords_y` (`coords_x`, `coords_y`),
    PRIMARY KEY (`id`),
    KEY `ix_nexus_bases_user_id` (`user_id`),
    KEY `ix_nexus_bases_file_id` (`file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_battles` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `attacking_losses` TEXT NULL,
    `attacking_units` TEXT NULL,
    `battle_id` INT NULL,
    `defender_building_levels` TEXT NULL,
    `defender_gold` DECIMAL(20,8) NULL,
    `defender_gold_stolen` TEXT NULL,
    `defender_units_not_in_village` TEXT NULL,
    `defending_losses` TEXT NULL,
    `defending_units` TEXT NULL,
    `destination_coords_x` INT NULL,
    `destination_coords_y` INT NULL,
    `destination_user_id` INT NULL,
    `origin_coords_x` INT NULL,
    `origin_coords_y` INT NULL,
    `origin_user_id` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_building_types` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `type` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_colors` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `color` VARCHAR(255) NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_nexus_colors_user_id` (`user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_nexus_colors_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_defences_sent` (
    `arrived` TINYINT(1) NULL,
    `battlecruiser_total` INT NULL,
    `destination_coords_x` INT NULL,
    `destination_coords_y` INT NULL,
    `destination_user_id` INT NULL,
    `duration` INT NULL,
    `glitcher_total` INT NULL,
    `goliath_total` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `marine_total` INT NULL,
    `origin_coords_x` INT NULL,
    `origin_coords_y` INT NULL,
    `origin_user_id` INT NULL,
    `scout_total` INT NULL,
    `siege_tank_total` INT NULL,
    `timestamp` DATETIME NULL,
    `wraith_total` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_nexus_defences_sent_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_epoch_rankings` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `attacks_sent` TEXT NULL,
    `base_count` INT NULL,
    `battles_lost` TEXT NULL,
    `battles_won` TEXT NULL,
    `defences_sent` TEXT NULL,
    `epoch_id` INT NULL,
    `gold_stolen` TEXT NULL,
    `rank` INT NULL,
    `timestamp` DATETIME NULL,
    `total_building_upgrades` TEXT NULL,
    `total_gold` DECIMAL(20,8) NULL,
    `total_supply` TEXT NULL,
    `total_unit_purchases` TEXT NULL,
    `total_unit_upgrades` TEXT NULL,
    `total_units` TEXT NULL,
    `user_id` INT NULL,
    `username` VARCHAR(255) NULL,
    UNIQUE KEY `uq_nexus_epoch_rankings_epoch_id_user_id` (`epoch_id`, `user_id`),
    PRIMARY KEY (`id`),
    KEY `ix_nexus_epoch_rankings_user_id` (`user_id`),
    KEY `ix_nexus_epoch_rankings_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_mining_speed` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `mines_level` INT NULL,
    `speed` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_reports_deleted` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `battle_id` INT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_nexus_reports_deleted_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_unit_purchases` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `coords_x` INT NULL,
    `coords_y` INT NULL,
    `quantity_purchased` TEXT NULL,
    `unit_id_purchased` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_unit_stats` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `air_damage` INT NULL,
    `building_damage` INT NULL,
    `cost` INT NULL,
    `duration` INT NULL,
    `engineering_bay_level` INT NULL,
    `factory_level` INT NULL,
    `gold_carrying_capacity` INT NULL,
    `ground_damage` INT NULL,
    `speed` INT NULL,
    `starport_level` INT NULL,
    `supply` INT NULL,
    `unit_id` INT NULL,
    `unit_level` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_unit_types` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `type` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_unit_upgrade_stats` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `damage_multiplier` DECIMAL(20,8) NULL,
    `duration` INT NULL,
    `unit_level` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_unit_upgrades` (
    `coords_x` INT NULL,
    `coords_y` INT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `timestamp` DATETIME NULL,
    `unit_id_upgraded` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_nexus_unit_upgrades_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nexus_units` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `battlecruiser_total` INT NULL,
    `coords_x` INT NULL,
    `coords_y` INT NULL,
    `glitcher_total` INT NULL,
    `goliath_total` INT NULL,
    `marine_total` INT NULL,
    `scout_total` INT NULL,
    `siege_tank_total` INT NULL,
    `wraith_total` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

