-- Menções com @ nas conversas em grupo (2026-12-07).
-- Aditiva e idempotente: nada é apagado, nenhuma mensagem muda.
-- Quem foi mencionado em cada mensagem (só metadado: o servidor valida
-- que só membros do grupo são mencionados; as linhas somem com a mensagem).
-- Aplicada em produção por ensureCommunicationsSchema() (src/lib/communications.ts);
-- este arquivo é o registro da migração.

CREATE TABLE IF NOT EXISTS chat_message_mentions (
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS chat_message_mentions_user_idx
  ON chat_message_mentions (user_id);
