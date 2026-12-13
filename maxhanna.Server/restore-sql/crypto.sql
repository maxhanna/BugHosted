-- Generated from the SQL used by maxhanna.Server controllers and services.
-- Every statement is safe to run more than once.

CREATE TABLE IF NOT EXISTS maxhanna.`btc_current_velocity_cache` (
    `difference` TEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `latest_price` DECIMAL(20,8) NULL,
    `previous_price` DECIMAL(20,8) NULL,
    `updated_at` DATETIME NULL,
    PRIMARY KEY (`id`),
    KEY `ix_btc_current_velocity_cache_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`coin_market_caps` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `coin_id` INT NULL,
    `inflow_change_24h` DECIMAL(20,8) NULL,
    `market_cap_cad` DECIMAL(20,8) NULL,
    `market_cap_usd` DECIMAL(20,8) NULL,
    `name` VARCHAR(255) NULL,
    `price_cad` DECIMAL(20,8) NULL,
    `price_change_percentage_24h` DECIMAL(20,8) NULL,
    `price_usd` DECIMAL(20,8) NULL,
    `recorded_at` DATETIME NULL,
    `symbol` VARCHAR(255) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`coin_monthly_performance` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `coin` VARCHAR(255) NULL,
    `end_market_cap_usd` DECIMAL(20,8) NULL,
    `end_price_usd` DECIMAL(20,8) NULL,
    `last_updated` DATETIME NULL,
    `market_cap_change_percentage` DECIMAL(20,8) NULL,
    `month` INT NULL,
    `price_change_percentage` DECIMAL(20,8) NULL,
    `start_market_cap_usd` DECIMAL(20,8) NULL,
    `start_price_usd` DECIMAL(20,8) NULL,
    `year` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`coin_value` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(255) NULL,
    `price_date` DATETIME NULL,
    `symbol` VARCHAR(255) NULL,
    `timestamp` DATETIME NULL,
    `value_cad` DECIMAL(20,8) NULL,
    `value_usd` DECIMAL(20,8) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_coin_value_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`coin_value_1d` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `avg_cad` DECIMAL(20,8) NULL,
    `avg_usd` DECIMAL(20,8) NULL,
    `min_id` INT NULL,
    `name` VARCHAR(255) NULL,
    `row_count` INT NULL,
    `symbol` VARCHAR(255) NULL,
    `ts_day` DATETIME NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_coin_value_1d_name_ts_day` (`name`, `ts_day`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`coin_value_1h` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `avg_cad` DECIMAL(20,8) NULL,
    `avg_usd` DECIMAL(20,8) NULL,
    `min_id` INT NULL,
    `name` VARCHAR(255) NULL,
    `row_count` INT NULL,
    `symbol` VARCHAR(255) NULL,
    `ts_hour` DATETIME NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_coin_value_1h_name_ts_hour` (`name`, `ts_hour`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`crypto_calendar_events` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `categories` LONGTEXT NULL,
    `coin_name` VARCHAR(255) NULL,
    `coin_symbol` VARCHAR(255) NULL,
    `created_date` DATETIME NULL,
    `date_end` DATETIME NULL,
    `date_type` VARCHAR(255) NULL,
    `description` LONGTEXT NULL,
    `event_date` DATETIME NULL,
    `event_id` INT NULL,
    `impact` VARCHAR(255) NULL,
    `impact_summary` LONGTEXT NULL,
    `is_estimated` TINYINT(1) NULL,
    `is_hot` TINYINT(1) NULL,
    `last_verified_at` DATETIME NULL,
    `proof_url` LONGTEXT NULL,
    `slug` VARCHAR(255) NULL,
    `snapshot_url` LONGTEXT NULL,
    `source` VARCHAR(255) NULL,
    `title` VARCHAR(255) NULL,
    `updated` DATETIME NULL,
    `updated_at` DATETIME NULL,
    PRIMARY KEY (`id`),
    KEY `ix_crypto_calendar_events_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`crypto_fear_greed` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `classification` VARCHAR(255) NULL,
    `timestamp_utc` DATETIME NULL,
    `updated` DATETIME NULL,
    `value` DECIMAL(20,8) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`crypto_global_metrics` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `active_cryptocurrencies` TEXT NULL,
    `active_exchanges` TEXT NULL,
    `active_market_pairs` TEXT NULL,
    `altcoin_market_cap` DECIMAL(20,8) NULL,
    `altcoin_volume_24h` DECIMAL(20,8) NULL,
    `altcoin_volume_24h_reported` DECIMAL(20,8) NULL,
    `btc_dominance` DECIMAL(20,8) NULL,
    `defi_market_cap` DECIMAL(20,8) NULL,
    `defi_volume_24h` DECIMAL(20,8) NULL,
    `derivatives_volume_24h` DECIMAL(20,8) NULL,
    `eth_dominance` DECIMAL(20,8) NULL,
    `last_updated` DATETIME NULL,
    `stablecoin_market_cap` DECIMAL(20,8) NULL,
    `stablecoin_volume_24h` DECIMAL(20,8) NULL,
    `timestamp_utc` DATETIME NULL,
    `total_market_cap` DECIMAL(20,8) NULL,
    `total_volume_24h` DECIMAL(20,8) NULL,
    `total_volume_24h_reported` DECIMAL(20,8) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`daily_price_averages` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `daily_usd_price` DECIMAL(20,8) NULL,
    `name` VARCHAR(255) NULL,
    `price_date` DATETIME NULL,
    `updated_at` DATETIME NULL,
    UNIQUE KEY `uq_daily_price_averages_name_price_date` (`name`, `price_date`),
    PRIMARY KEY (`id`),
    KEY `ix_daily_price_averages_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`exchange_rates` (
    `base_currency` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `prepared` TEXT NULL,
    `rate` DECIMAL(20,8) NULL,
    `target_currency` VARCHAR(255) NULL,
    `timestamp` DATETIME NULL,
    PRIMARY KEY (`id`),
    KEY `ix_exchange_rates_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`exchange_rates_1d` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `avg_rate` DECIMAL(20,8) NULL,
    `base_currency` VARCHAR(255) NULL,
    `min_id` INT NULL,
    `row_count` INT NULL,
    `target_currency` VARCHAR(255) NULL,
    `ts_day` DATETIME NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_exchange_rates_1d_target_currency_ts_day` (`target_currency`, `ts_day`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`exchange_rates_1h` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `avg_rate` DECIMAL(20,8) NULL,
    `base_currency` VARCHAR(255) NULL,
    `min_id` INT NULL,
    `row_count` INT NULL,
    `target_currency` VARCHAR(255) NULL,
    `ts_hour` DATETIME NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_exchange_rates_1h_target_currency_ts_hour` (`target_currency`, `ts_hour`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`latest_coin_value` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(255) NULL,
    `symbol` VARCHAR(255) NULL,
    `timestamp` DATETIME NULL,
    `value_cad` DECIMAL(20,8) NULL,
    `value_usd` DECIMAL(20,8) NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_latest_coin_value_name` (`name`),
    KEY `ix_latest_coin_value_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`latest_exchange_rate` (
    `base_currency` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `rate` DECIMAL(20,8) NULL,
    `target_currency` VARCHAR(255) NULL,
    `timestamp` DATETIME NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_latest_exchange_rate_target_currency` (`target_currency`),
    KEY `ix_latest_exchange_rate_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`market_sentiment_analysis` (
    `analysis_text` TEXT NULL,
    `created` DATETIME NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `sentiment_score` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`nicehash_api_keys` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `apikey` TEXT NULL,
    `apisecret` TEXT NULL,
    `orgid` TEXT NULL,
    `ownership` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_nicehash_api_keys_ownership` (`ownership`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_bot_status` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `coin` VARCHAR(255) NULL,
    `is_running` TINYINT(1) NULL,
    `strategy` VARCHAR(255) NULL,
    `updated` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_trade_bot_status_user_id_coin` (`user_id`, `coin`),
    KEY `ix_trade_bot_status_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_configuration` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `coin_reserve_usdc_value` DECIMAL(20,8) NULL,
    `from_coin` VARCHAR(255) NULL,
    `max_trade_time_to_live` DECIMAL(20,8) NULL,
    `max_trade_type_occurances` DECIMAL(20,8) NULL,
    `maximum_daily_buy_percentage` DECIMAL(20,8) NULL,
    `maximum_from_balance` DECIMAL(20,8) NULL,
    `maximum_to_trade_amount` INT NULL,
    `minimum_from_trade_amount` INT NULL,
    `reserve_sell_percentage` DECIMAL(20,8) NULL,
    `strategy` VARCHAR(255) NULL,
    `to_coin` VARCHAR(255) NULL,
    `trade_stop_loss` DECIMAL(20,8) NULL,
    `trade_stop_loss_percentage` DECIMAL(20,8) NULL,
    `trade_threshold` DECIMAL(20,8) NULL,
    `updated` DATETIME NULL,
    `user_id` INT NULL,
    `volume_spike_max_trade_occurances` DECIMAL(20,8) NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_trade_configuration_user_id_from_coin_to_coin` (`user_id`, `from_coin`, `to_coin`),
    KEY `ix_trade_configuration_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_daily_profit` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `absolute_profit_usdc` TEXT NULL,
    `cumulative_profit_usdc` TEXT NULL,
    `end_btc` TEXT NULL,
    `end_btc_price_usdc` TEXT NULL,
    `end_usdc` TEXT NULL,
    `profit_usdc` TEXT NULL,
    `start_btc` TEXT NULL,
    `start_btc_price_usdc` TEXT NULL,
    `start_usdc` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_history` (
    `coin_balance` DECIMAL(20,8) NULL,
    `coin_price_cad` TEXT NULL,
    `coin_price_usdc` TEXT NULL,
    `fee_updated_at` DATETIME NULL,
    `fees` TEXT NULL,
    `from_currency` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `is_reserved` TINYINT(1) NULL,
    `matching_trade_id` INT NULL,
    `strategy` VARCHAR(255) NULL,
    `timestamp` DATETIME NULL,
    `to_currency` VARCHAR(255) NULL,
    `trade_value_cad` TEXT NULL,
    `trade_value_usdc` TEXT NULL,
    `usdc_balance` DECIMAL(20,8) NULL,
    `user_id` INT NULL,
    `value` DECIMAL(20,8) NULL,
    PRIMARY KEY (`id`),
    KEY `ix_trade_history_user_id` (`user_id`),
    KEY `ix_trade_history_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_indicators` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `current_volume_value` DECIMAL(20,8) NULL,
    `from_coin` VARCHAR(255) NULL,
    `high_price_value` DECIMAL(20,8) NULL,
    `macd_bullish` TEXT NULL,
    `macd_histogram` TEXT NULL,
    `macd_line_value` DECIMAL(20,8) NULL,
    `macd_signal_value` DECIMAL(20,8) NULL,
    `retracement_from_high` TEXT NULL,
    `retracement_from_high_value` DECIMAL(20,8) NULL,
    `rsi_14_day` TEXT NULL,
    `to_coin` VARCHAR(255) NULL,
    `updated` DATETIME NULL,
    `volume_20_day_avg_value` DECIMAL(20,8) NULL,
    `volume_above_20_day_avg` TEXT NULL,
    `vwap_24_hour` TEXT NULL,
    `vwap_24_hour_value` DECIMAL(20,8) NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_market_daily_volume` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `daily_volume_usdc` TEXT NULL,
    `pair` TEXT NULL,
    `updated_at` DATETIME NULL,
    `volume_date` DATETIME NULL,
    PRIMARY KEY (`id`),
    KEY `ix_trade_market_daily_volume_updated_at` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_market_volumes` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `pair` TEXT NULL,
    `timestamp` DATETIME NULL,
    `volume_coin` TEXT NULL,
    `volume_usdc` TEXT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_trade_market_volumes_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_momentum_accumulation` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `best_coin_price_usdc` TEXT NULL,
    `coin_price_usdc` TEXT NULL,
    `from_currency` VARCHAR(255) NULL,
    `starting_coin_price_usdc` TEXT NULL,
    `strategy` VARCHAR(255) NULL,
    `timestamp` DATETIME NULL,
    `to_currency` VARCHAR(255) NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    KEY `ix_trade_momentum_accumulation_user_id` (`user_id`),
    KEY `ix_trade_momentum_accumulation_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_monthly_profit` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `absolute_profit_usdc` TEXT NULL,
    `cumulative_profit_usdc` TEXT NULL,
    `end_btc` TEXT NULL,
    `end_btc_price_usdc` TEXT NULL,
    `end_usdc` TEXT NULL,
    `profit_usdc` TEXT NULL,
    `start_btc` TEXT NULL,
    `start_btc_price_usdc` TEXT NULL,
    `start_usdc` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_pair_min_orders` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `min_volume` DECIMAL(20,8) NULL,
    `pair` TEXT NULL,
    `timestamp` DATETIME NULL,
    PRIMARY KEY (`id`),
    KEY `ix_trade_pair_min_orders_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_price_checks` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `coin` VARCHAR(255) NULL,
    `price_usdc` TEXT NULL,
    `timestamp` DATETIME NULL,
    `user_id` INT NULL,
    UNIQUE KEY `uq_trade_price_checks_user_id_coin` (`user_id`, `coin`),
    PRIMARY KEY (`id`),
    KEY `ix_trade_price_checks_user_id` (`user_id`),
    KEY `ix_trade_price_checks_timestamp` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`trade_weekly_profit` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `absolute_profit_usdc` TEXT NULL,
    `cumulative_profit_usdc` TEXT NULL,
    `end_btc` TEXT NULL,
    `end_btc_price_usdc` TEXT NULL,
    `end_usdc` TEXT NULL,
    `profit_usdc` TEXT NULL,
    `start_btc` TEXT NULL,
    `start_btc_price_usdc` TEXT NULL,
    `start_usdc` TEXT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_btc_wallet_balance` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `balance` TEXT NULL,
    `fetched_at` DATETIME NULL,
    `wallet_id` INT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_btc_wallet_info` (
    `btc_address` VARCHAR(255) NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `last_fetched` DATETIME NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_btc_wallet_info_user_id` (`user_id`),
    KEY `ix_user_btc_wallet_info_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.`user_kraken_api_keys` (
    `api_key` TEXT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `private_key` TEXT NULL,
    `user_id` INT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_kraken_api_keys_user_id` (`user_id`),
    KEY `ix_user_kraken_api_keys_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

