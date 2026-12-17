-- 0017: Portal Financeiro — imagem, local e motivo nas compras do bloco.
--
-- A compra ganha a foto do item (imagem, data URL base64 — mesmo padrão
-- das fotos de perfil e dos recibos), onde foi feita (local, ex.: nome da
-- loja) e o motivo da compra. Os três são opcionais: compras antigas
-- seguem válidas e a tela mostra "não informado" onde faltar.
ALTER TABLE bloco_compras ADD COLUMN IF NOT EXISTS imagem TEXT; -- data URL base64 da foto do item
ALTER TABLE bloco_compras ADD COLUMN IF NOT EXISTS local TEXT; -- onde foi feita (loja/local)
ALTER TABLE bloco_compras ADD COLUMN IF NOT EXISTS motivo TEXT; -- motivo da compra
