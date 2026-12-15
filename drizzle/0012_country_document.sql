-- País do integrante e documento de identidade genérico (cadastro
-- internacional): cadastros antigos continuam válidos sem eles (país
-- ausente = Brasil) e o código não quebra enquanto esta migração não
-- foi aplicada (a leitura é defensiva, como na 0011).
ALTER TABLE users ADD COLUMN IF NOT EXISTS country TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS document_id TEXT;
