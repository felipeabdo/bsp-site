-- Criptografia de ponta a ponta do chat (2026-12-07).
-- Aditiva e idempotente: nada é apagado, nenhuma mensagem antiga muda.
-- O servidor vira correio temporário: texto e mídia novos viajam cifrados
-- (AES-GCM, no aparelho) e o banco guarda só o cifrado opaco. As tabelas
-- novas (chaves públicas, envelopes, pedidos de chave) também são opacas
-- para o servidor: a chave privada de cada aparelho nunca sai dele.
-- Aplicada em produção por ensureCommunicationsSchema() (src/lib/communications.ts);
-- este arquivo é o registro da migração.

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS encrypted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS enc_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS client_id TEXT;
ALTER TABLE chat_attachments ADD COLUMN IF NOT EXISTS encrypted BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
  BEGIN
    IF EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'chat_messages_body_length_check'
    ) THEN
      ALTER TABLE chat_messages DROP CONSTRAINT chat_messages_body_length_check;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'chat_messages_body_length_check_v2'
    ) THEN
      ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_body_length_check_v2
        CHECK ((NOT encrypted AND char_length(btrim(body)) BETWEEN 1 AND 2000)
          OR (encrypted AND char_length(btrim(body)) BETWEEN 1 AND 20000));
    END IF;
  END $$;

CREATE TABLE IF NOT EXISTS chat_device_keys (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  public_key_jwk TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, device_id)
);
CREATE INDEX IF NOT EXISTS chat_device_keys_user_idx ON chat_device_keys (user_id);

CREATE TABLE IF NOT EXISTS chat_key_envelopes (
  id SERIAL PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  recipient_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_device_id TEXT NOT NULL,
  sender_device_id TEXT NOT NULL,
  envelope TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_key_envelopes_recipient_idx
  ON chat_key_envelopes (conversation_id, recipient_user_id, recipient_device_id);
CREATE INDEX IF NOT EXISTS chat_key_envelopes_recipient_user_idx
  ON chat_key_envelopes (recipient_user_id, recipient_device_id);

CREATE TABLE IF NOT EXISTS chat_key_requests (
  id SERIAL PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  requester_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requester_device_id TEXT NOT NULL,
  requester_public_key_jwk TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_key_requests_device_idx
  ON chat_key_requests (conversation_id, requester_device_id);
CREATE INDEX IF NOT EXISTS chat_key_requests_conversation_idx
  ON chat_key_requests (conversation_id);
