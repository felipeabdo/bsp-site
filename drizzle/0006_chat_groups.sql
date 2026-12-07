-- Grupos de conversa (2026-12-07).
-- Aditiva e idempotente: nada é apagado, nenhuma mensagem muda.
-- A mesma tabela de conversas ganha kind/name/photo_data; o par ordenado
-- só vale para conversas diretas (fica NULL no grupo) e os membros vivem
-- em chat_conversation_members. Leituras de grupo são por pessoa
-- (chat_message_reads) — numa conversa direta o read_at da mensagem
-- basta, porque só há um leitor.
-- Aplicada em produção por ensureCommunicationsSchema() (src/lib/communications.ts);
-- este arquivo é o registro da migração.

ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'direct';
ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS photo_data TEXT;
ALTER TABLE chat_conversations ALTER COLUMN user_low_id DROP NOT NULL;
ALTER TABLE chat_conversations ALTER COLUMN user_high_id DROP NOT NULL;
DO $$
  BEGIN
    IF EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'chat_conversations_pair_order_check'
        AND pg_get_constraintdef(oid) NOT LIKE '%group%'
    ) THEN
      ALTER TABLE chat_conversations DROP CONSTRAINT chat_conversations_pair_order_check;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'chat_conversations_pair_order_check'
    ) THEN
      ALTER TABLE chat_conversations ADD CONSTRAINT chat_conversations_pair_order_check
        CHECK ((kind = 'group') OR (user_low_id IS NOT NULL AND user_high_id IS NOT NULL AND user_low_id < user_high_id));
    END IF;
  END $$;
CREATE TABLE IF NOT EXISTS chat_conversation_members (
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS chat_conversation_members_user_idx
  ON chat_conversation_members (user_id);
CREATE TABLE IF NOT EXISTS chat_message_reads (
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS chat_message_reads_user_idx
  ON chat_message_reads (user_id);
