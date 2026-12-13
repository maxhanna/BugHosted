-- HostAI chat history. Kept apart from maxhanna.host_ai_calls, which records
-- rate-limit counts. The server does not apply this file on start. Call
-- RestoreSqlSchema.EnsureCreatedAsync from Program.cs when the tables are needed.
CREATE TABLE IF NOT EXISTS maxhanna.host_ai_conversations (
    user_id INT NOT NULL,
    id VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    memory JSON NULL,
    medical JSON NULL,
    PRIMARY KEY (user_id, id),
    KEY ix_host_ai_conversations_user_updated (user_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS maxhanna.host_ai_messages (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id INT NOT NULL,
    conversation_id VARCHAR(64) NOT NULL,
    position INT NOT NULL,
    role VARCHAR(16) NOT NULL,
    kind VARCHAR(16) NOT NULL DEFAULT 'text',
    content LONGTEXT NOT NULL,
    generation_ms INT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    KEY ix_host_ai_messages_conversation (user_id, conversation_id, position),
    CONSTRAINT fk_host_ai_messages_conversation
        FOREIGN KEY (user_id, conversation_id)
        REFERENCES maxhanna.host_ai_conversations (user_id, id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
