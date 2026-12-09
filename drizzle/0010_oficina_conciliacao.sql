-- Conciliação por extrato da Oficina BSP: pagadores lembrados.
-- Um pagador pode pagar para vários alunos (1:N) e um aluno pode ter
-- vários pagadores (N:1): cada par (pagador, aluno) é uma linha.
CREATE TABLE IF NOT EXISTS oficina_payer_aliases (
  id SERIAL PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES users(member_id) ON DELETE CASCADE,
  payer_name TEXT NOT NULL,
  payer_key TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (payer_key, member_id)
);
CREATE INDEX IF NOT EXISTS oficina_payer_aliases_payer_key_idx ON oficina_payer_aliases (payer_key);
