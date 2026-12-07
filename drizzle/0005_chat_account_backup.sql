-- Sincronização do backup cifrado do chat pela conta (2026-12-07).
-- Aditiva e idempotente: nada é apagado, nenhuma mensagem muda.
-- O servidor guarda UM arquivo opaco por usuário (o mesmo formato do
-- backup local: JSON cifrado com PBKDF2 + AES-GCM, com a senha que só a
-- pessoa conhece), o tamanho e a data do último envio. Sem a senha, o
-- arquivo não abre — nem para o servidor. Só a versão mais recente é
-- guardada: nada de histórico de versões enchendo o banco.
-- Aplicada em produção por ensureCommunicationsSchema() (src/lib/communications.ts);
-- este arquivo é o registro da migração.

CREATE TABLE IF NOT EXISTS chat_account_backups (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
