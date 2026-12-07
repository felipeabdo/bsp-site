-- Apagar as próprias mensagens no chat (aviso discreto no lugar).
-- Migration aditiva e idempotente: pode ser aplicada mais de uma vez via psql,
-- por exemplo:  psql "$DATABASE_URL" -f src/db/migrations/0005_apagar_mensagens.sql
-- Não altera nem apaga nenhuma tabela ou mensagem existente: mensagens
-- antigas continuam intactas, com deleted_at NULL.
--
-- A exclusão em si é feita pelo servidor (src/lib/communications.ts,
-- deleteChatMessage): a linha vira aviso (deleted_at), as reações são
-- removidas, o anexo e a cópia do estudo são apagados, a mensagem sai
-- da contagem de não lidas e a notificação dela perde o conteúdo.

BEGIN;

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP;

COMMIT;
