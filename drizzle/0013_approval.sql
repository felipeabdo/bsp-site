-- Aprovação de cadastro pelo admin (2026-12-15): todo cadastro novo nasce
-- pendente e só entra após aprovação. Cadastros antigos continuam válidos
-- (padrão "aprovado"), sem travar ninguém que já usa o site.
ALTER TABLE users ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'aprovado';
