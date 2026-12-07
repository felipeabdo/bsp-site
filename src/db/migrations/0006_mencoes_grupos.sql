-- Menções com @ nas conversas em grupo (2026-12-07).
-- Migration aditiva e idempotente: pode ser aplicada mais de uma vez via psql,
-- por exemplo:  psql "$DATABASE_URL" -f src/db/migrations/0006_mencoes_grupos.sql
-- Não altera nem apaga nenhuma tabela ou mensagem existente: mensagens
-- antigas continuam intactas, sem menções (é como não ter menção).
--
-- Aplicada em produção por ensureCommunicationsSchema()
-- (src/lib/communications.ts); este arquivo é o registro da migração.
-- A menção é só metadado (quem foi mencionado, não o conteúdo): o
-- servidor valida que só membros do grupo são mencionados e as linhas
-- somem junto com a mensagem (ON DELETE CASCADE).

BEGIN;

CREATE TABLE IF NOT EXISTS chat_message_mentions (
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS chat_message_mentions_user_idx
  ON chat_message_mentions (user_id);

COMMIT;
