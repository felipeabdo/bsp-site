-- Adiciona a configuração completa dos slots aos estudos privados.
-- Nullable de propósito: os registros antigos continuam válidos e a API
-- reconstrói um slot de compatibilidade usando music_assignments.pattern.
ALTER TABLE music_assignments
  ADD COLUMN IF NOT EXISTS sound_slots JSONB;
