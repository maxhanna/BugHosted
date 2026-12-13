-- Private NPC chat memory: one history per player and NPC. The server also
-- creates this table on first use, so a fresh database can talk at once.
CREATE TABLE IF NOT EXISTS maxhanna.d2_npc_chat_messages (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id INT NOT NULL,
    npc_slug VARCHAR(64) NOT NULL,
    character_name VARCHAR(64) NOT NULL DEFAULT '',
    act TINYINT UNSIGNED NOT NULL DEFAULT 1,
    difficulty VARCHAR(16) NOT NULL DEFAULT 'normal',
    role VARCHAR(16) NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY ix_d2_npc_chat_lookup (user_id, npc_slug, id),
    KEY ix_d2_npc_chat_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
