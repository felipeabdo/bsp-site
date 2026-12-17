-- 0014: Cobrança mensal padrão da Oficina BSP.
-- Uma única linha de configuração (id = 1) com valor, dia do mês, tipo e
-- descrição; e a origem da cobrança (manual | automatica) + mês de
-- referência (YYYY-MM) para identificar a cobrança automática de cada
-- aluno/mês. A geração é preguiçosa: quando a tela da Oficina é aberta
-- (ou a rota de listagem é chamada) em dia igual ou posterior ao dia
-- configurado, o site cria as cobranças do mês para os alunos
-- matriculados até aquele dia — ver src/lib/oficina-cobranca-padrao.ts.
-- Não há relógio no servidor disparando sozinho. A suspensão continua
-- pausada (COBRANCA_ATIVA=false): gerar a cobrança não suspende ninguém.
CREATE TABLE IF NOT EXISTS oficina_cobranca_padrao (
  id INTEGER PRIMARY KEY, -- sempre 1: configuração única da oficina
  amount_cents INTEGER NOT NULL DEFAULT 15000,
  due_day INTEGER NOT NULL DEFAULT 10 CHECK (due_day BETWEEN 1 AND 28),
  kind TEXT NOT NULL DEFAULT 'mensalidade',
  description_template TEXT NOT NULL DEFAULT 'Mensalidade — {mes}/{ano}',
  ativa BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Configuração inicial: mensalidade de R$ 150,00, dia 10, ativa.
INSERT INTO oficina_cobranca_padrao (id, amount_cents, due_day, kind, description_template, ativa)
VALUES (1, 15000, 10, 'mensalidade', 'Mensalidade — {mes}/{ano}', TRUE)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE oficina_charges
  ADD COLUMN IF NOT EXISTS origem TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS referencia_mes TEXT;

-- Idempotência no banco: no máximo uma cobrança automática por aluno/mês.
-- O lançamento manual não entra aqui (origem='manual'), então o override
-- especial continua sempre permitido.
CREATE UNIQUE INDEX IF NOT EXISTS oficina_charges_auto_mes_idx
  ON oficina_charges (member_id, referencia_mes)
  WHERE origem = 'automatica' AND referencia_mes IS NOT NULL;
