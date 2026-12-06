-- Chat entre integrantes logados e notificações da administração.
-- Migration aditiva e idempotente: pode ser aplicada mais de uma vez via psql,
-- por exemplo:  psql "$DATABASE_URL" -f src/db/migrations/0004_chat_e_notificacoes.sql
-- Não altera nem apaga nenhuma tabela existente.

BEGIN;

-- Conversa direta entre duas pessoas. O par é guardado ordenado
-- (user_low_id < user_high_id) para o índice único impedir conversas
-- duplicadas independentemente de quem iniciou.
CREATE TABLE IF NOT EXISTS chat_conversations (
  id SERIAL PRIMARY KEY,
  user_low_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_high_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_conversations_pair_order_check CHECK (user_low_id < user_high_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS chat_conversations_pair_idx
  ON chat_conversations (user_low_id, user_high_id);
CREATE INDEX IF NOT EXISTS chat_conversations_low_updated_idx
  ON chat_conversations (user_low_id, updated_at);
CREATE INDEX IF NOT EXISTS chat_conversations_high_updated_idx
  ON chat_conversations (user_high_id, updated_at);

CREATE TABLE IF NOT EXISTS chat_messages (
  id SERIAL PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  read_at TIMESTAMP,
  CONSTRAINT chat_messages_body_length_check
    CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000)
);

CREATE INDEX IF NOT EXISTS chat_messages_conversation_created_idx
  ON chat_messages (conversation_id, created_at, id);
CREATE INDEX IF NOT EXISTS chat_messages_unread_idx
  ON chat_messages (conversation_id, sender_id)
  WHERE read_at IS NULL;

-- Notificação enviada pela administração. audience_label descreve em texto
-- para quem foi; os destinatários concretos ficam na tabela seguinte.
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience_type TEXT NOT NULL,
  audience_label TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT notifications_title_length_check
    CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  CONSTRAINT notifications_body_length_check
    CHECK (char_length(btrim(body)) BETWEEN 1 AND 2500),
  CONSTRAINT notifications_audience_type_check
    CHECK (audience_type IN ('all', 'category', 'instrument', 'users'))
);

CREATE INDEX IF NOT EXISTS notifications_created_idx
  ON notifications (created_at);

-- Um registro por destinatário, para persistir a leitura de cada pessoa.
CREATE TABLE IF NOT EXISTS notification_recipients (
  notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (notification_id, user_id)
);

CREATE INDEX IF NOT EXISTS notification_recipients_user_unread_idx
  ON notification_recipients (user_id)
  WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS notification_recipients_user_created_idx
  ON notification_recipients (user_id, created_at);

COMMIT;
