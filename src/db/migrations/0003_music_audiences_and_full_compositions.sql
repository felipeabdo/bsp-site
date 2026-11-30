BEGIN;

-- Separa os envios privados por público e permite salvar músicas completas em seções.
-- Execute no PostgreSQL antes de publicar a versão com o compositor multipista.

ALTER TABLE music_assignments
  ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'profissional';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'music_assignments_audience_check'
  ) THEN
    ALTER TABLE music_assignments
      ADD CONSTRAINT music_assignments_audience_check
      CHECK (audience IN ('oficina', 'profissional'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS music_assignments_audience_created_idx
  ON music_assignments (audience, created_at DESC);

CREATE TABLE IF NOT EXISTS music_compositions (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  bpm INTEGER NOT NULL DEFAULT 92 CHECK (bpm BETWEEN 40 AND 220),
  arrangement JSONB NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS music_compositions_updated_idx
  ON music_compositions (updated_at DESC);

COMMIT;
