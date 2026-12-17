-- 0016: Portal Financeiro do bloco, Fase 2 — recibos e anti-duplicidade.
--
-- Uma tabela nova, sem tocar nas existentes:
-- - bloco_recibos: um comprovante recebido (upload na aba Financeiro ou
--   WhatsApp, quando ligado). Entra como "pendente" na fila para
--   conferir; só a CONFIRMAÇÃO MANUAL dá baixa — nunca automática.
--   O arquivo vai em arquivo_data como data URL base64, o mesmo padrão
--   das fotos de perfil do integrante (src/app/api/me/photos/route.ts).
--   O texto legível de um PDF é guardado em texto_extraido com os
--   campos extraídos em campos_extraidos; imagem não tem OCR — os
--   campos são preenchidos à mão pelo admin olhando a prévia.
--
-- Anti-duplicidade: nenhuma tabela nova para isso — o motor é a função
-- compartilhada buscarBaixaExistente (src/lib/portal-dedup.ts), que lê
-- as baixas que já existem (oficina_charges pagas, partes de compras
-- pagas e recibos confirmados) e casa por referência, por alvo ou por
-- pagador + valor + data. Quando casa, a segunda via vira "ja-baixado"
-- e nenhuma baixa nova acontece.
CREATE TABLE IF NOT EXISTS bloco_recibos (
  id SERIAL PRIMARY KEY,
  origem TEXT NOT NULL DEFAULT 'upload', -- upload | whatsapp
  status TEXT NOT NULL DEFAULT 'pendente', -- pendente | confirmado | ja-baixado | descartado
  member_id TEXT REFERENCES users(member_id) ON DELETE SET NULL, -- pagador confirmado
  pagador_nome TEXT, -- nome como veio no recibo, antes de confirmar
  valor_cents INTEGER, -- valor confirmado (centavos)
  data TEXT, -- YYYY-MM-DD do pagamento
  referencia TEXT, -- txid / nº do comprovante
  alvo_tipo TEXT, -- oficina | compra
  alvo_id INTEGER,
  arquivo_nome TEXT NOT NULL,
  arquivo_tipo TEXT NOT NULL, -- image/jpeg | image/png | image/webp | application/pdf
  arquivo_data TEXT NOT NULL, -- data URL base64 (mesmo padrão das fotos)
  texto_extraido TEXT, -- texto legível do PDF (vazio para imagem: sem OCR)
  campos_extraidos JSONB, -- {valorCents?, data?, pagador?, referencia?, fontes}
  observacao TEXT, -- motivo de já-baixado, etc.
  criado_por TEXT NOT NULL, -- memberId do admin (ou 'whatsapp')
  criado_em TIMESTAMP NOT NULL DEFAULT NOW(),
  confirmado_por TEXT,
  confirmado_em TIMESTAMP
);

CREATE INDEX IF NOT EXISTS bloco_recibos_status_idx ON bloco_recibos(status);
CREATE INDEX IF NOT EXISTS bloco_recibos_member_idx ON bloco_recibos(member_id);
CREATE INDEX IF NOT EXISTS bloco_recibos_data_idx ON bloco_recibos(data);
