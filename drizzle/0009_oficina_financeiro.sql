-- 0009: Financeiro da Oficina BSP — matrículas e cobranças.
-- O status do aluno (Ativo/Suspenso) é derivado das cobranças no código
-- (src/lib/oficina-financeiro.ts): Suspenso quando há cobrança vencida
-- (vencimento passado e não paga); Ativo quando está em dia. Nada aqui
-- muda o status de integrante do bloco (categoria fundador/atual/ex).
CREATE TABLE IF NOT EXISTS oficina_enrollments (
  id SERIAL PRIMARY KEY,
  member_id TEXT NOT NULL UNIQUE REFERENCES users(member_id) ON DELETE CASCADE,
  started_at TIMESTAMP NOT NULL DEFAULT NOW(),
  created_by TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS oficina_charges (
  id SERIAL PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES users(member_id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'mensalidade',
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendente',
  paid_at TIMESTAMP,
  paid_method TEXT,
  paid_reference TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS oficina_charges_member_idx ON oficina_charges(member_id);
