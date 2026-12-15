-- CPF e RG do integrante (cadastro e carteirinha): dados pessoais usados
-- na exportação da carteirinha em PDF. Colunas anuláveis: cadastros
-- antigos continuam válidos sem elas, e o código não quebra enquanto
-- esta migração não foi aplicada (a leitura é defensiva).
ALTER TABLE users ADD COLUMN IF NOT EXISTS cpf TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS rg TEXT;
