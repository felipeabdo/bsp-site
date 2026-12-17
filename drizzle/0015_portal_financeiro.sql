-- 0015: Portal Financeiro do bloco — compras do bloco e distribuição entre integrantes.
--
-- Duas tabelas novas, sem tocar nas existentes:
-- - bloco_compras: uma compra do bloco (ex.: instrumento, figurino, transporte),
--   com valor total em centavos, data, categoria e comprovante opcional.
-- - bloco_compra_distribuicoes: a parte de cada integrante numa compra, com
--   status pendente/pago e a referência da baixa quando paga. A parte vence
--   na data da compra (não há vencimento próprio por parte): parte pendente
--   cuja compra tem data anterior a hoje está vencida para o cálculo de
--   inadimplência (ver src/lib/portal-financeiro.ts).
--
-- A inadimplência segue atrás do portão COBRANCA_ATIVA=false
-- (src/lib/oficina-financeiro.ts): enquanto os pagamentos não estiverem
-- ativos, ninguém é tratado como inadimplente e nenhum status de
-- integrante é alterado. O cálculo real já existe no código, só não vale
-- ainda — ver o portão em src/lib/portal-financeiro.ts.
CREATE TABLE IF NOT EXISTS bloco_compras (
  id SERIAL PRIMARY KEY,
  descricao TEXT NOT NULL,
  valor_total_cents INTEGER NOT NULL CHECK (valor_total_cents > 0),
  data TEXT NOT NULL, -- YYYY-MM-DD, data da compra
  categoria TEXT NOT NULL DEFAULT 'outro', -- instrumento | figurino | transporte | evento | manutencao | outro
  comprovante TEXT, -- URL ou referência do comprovante
  criado_por TEXT NOT NULL, -- memberId do admin que lançou a compra
  criado_em TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bloco_compra_distribuicoes (
  id SERIAL PRIMARY KEY,
  compra_id INTEGER NOT NULL REFERENCES bloco_compras(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES users(member_id) ON DELETE CASCADE,
  valor_cents INTEGER NOT NULL CHECK (valor_cents > 0),
  status TEXT NOT NULL DEFAULT 'pendente', -- pendente | pago
  pago_em TIMESTAMP,
  baixa_id TEXT, -- txid / comprovante da baixa
  UNIQUE (compra_id, member_id)
);

CREATE INDEX IF NOT EXISTS bloco_compras_data_idx ON bloco_compras(data);
CREATE INDEX IF NOT EXISTS bloco_compra_distribuicoes_compra_idx ON bloco_compra_distribuicoes(compra_id);
CREATE INDEX IF NOT EXISTS bloco_compra_distribuicoes_member_idx ON bloco_compra_distribuicoes(member_id);
