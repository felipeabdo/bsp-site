-- Chamadas de vídeo nas conversas (2026-12-07).
-- Aditiva e idempotente: nada é apagado, nenhuma mensagem antiga muda.
-- O servidor guarda SÓ metadados (qual conversa, qual sala, quem começou,
-- quem está dentro, quando acabou). O áudio e o vídeo nunca passam pelo
-- servidor do bloco: vão para a sala do Jitsi Meet gratuito (meet.jit.si).
-- A sala tem um sufixo aleatório e só é devolvida a quem participa da
-- conversa. A chamada acaba quando o último participante sai, ou sozinha
-- quando ninguém responde ao "estou aqui" por 2 minutos.
-- Aplicada em produção por ensureCommunicationsSchema() (src/lib/communications.ts);
-- este arquivo é o registro da migração.

CREATE TABLE IF NOT EXISTS chat_video_calls (
  id SERIAL PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  room TEXT NOT NULL,
  started_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at TIMESTAMP NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_video_calls_room_idx ON chat_video_calls (room);
CREATE INDEX IF NOT EXISTS chat_video_calls_conversation_idx ON chat_video_calls (conversation_id, started_at);

CREATE TABLE IF NOT EXISTS chat_video_call_participants (
  call_id INTEGER NOT NULL REFERENCES chat_video_calls(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_seen_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (call_id, user_id)
);
CREATE INDEX IF NOT EXISTS chat_video_call_participants_user_idx ON chat_video_call_participants (user_id);
