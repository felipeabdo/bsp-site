import dotenv from "dotenv";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { Pool } from "pg";

dotenv.config({ path: ".env.local" });
if (!process.env.DATABASE_URL) dotenv.config();
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL não encontrado em .env.local.");

const candidates = [
  ...process.argv.slice(2).map((path) => resolve(path)),
  resolve("recoreco-texture.wav"),
  resolve("assets/audio/recoreco-texture.wav"),
  resolve("public/audio/recoreco-texture.wav"),
  resolve(homedir(), "Downloads/recoreco-texture.wav"),
];
let audioPath = null;
for (const candidate of candidates) {
  try {
    if ((await stat(candidate)).isFile()) { audioPath = candidate; break; }
  } catch { /* tenta o próximo caminho */ }
}
if (!audioPath) {
  console.error("Arquivo real não encontrado.");
  console.error("Baixe recoreco-texture.wav na página do Freesound e execute:");
  console.error("  node scripts/import-reco-reco-sample-bsp.mjs /caminho/para/recoreco-texture.wav");
  process.exit(2);
}

const bytes = await readFile(audioPath);
if (bytes.length < 44 || bytes.length > 5 * 1024 * 1024) {
  throw new Error(`Tamanho inesperado do WAV: ${bytes.length} bytes (limite de 5 MB).`);
}
if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") {
  throw new Error("O arquivo não tem cabeçalho WAV/RIFF válido; nada foi gravado no banco.");
}

const voice = "guira";
const slotId = "sound-1";
const sampleName = "Kit CC0 Santo Pecado · reco-reco-texture-andrescompovigo · Reco-reco · raspagem real (andrescompovigo)";
const prefix = "Kit CC0 Santo Pecado · reco-reco-texture-andrescompovigo ·";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let client;
try {
  const existing = await pool.query(
    "SELECT sample_name FROM music_sound_samples WHERE voice = $1 AND slot_id = $2 LIMIT 1",
    [voice, slotId],
  );
  if (existing.rowCount && !existing.rows[0].sample_name.startsWith(prefix)) {
    throw new Error(`Já existe uma gravação diferente em ${voice}/${slotId} (${existing.rows[0].sample_name}). Ela foi preservada; não vou sobrescrevê-la.`);
  }
  if (existing.rowCount) {
    console.log(`A gravação do kit já está cadastrada: ${existing.rows[0].sample_name}`);
  } else {
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO music_sound_samples (voice, slot_id, sample_data, sample_mime, sample_name, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (voice, slot_id) DO UPDATE SET
         sample_data = EXCLUDED.sample_data,
         sample_mime = EXCLUDED.sample_mime,
         sample_name = EXCLUDED.sample_name,
         updated_at = NOW()`,
      [voice, slotId, bytes.toString("base64"), "audio/wav", sampleName],
    );
    await client.query("COMMIT");
    console.log(`Gravação real importada em ${voice}/${slotId}: ${bytes.length} bytes.`);
  }
  console.log(`Arquivo utilizado: ${audioPath}`);
} catch (error) {
  if (client) {
    try { await client.query("ROLLBACK"); } catch { /* preserva o erro original */ }
  }
  throw error;
} finally {
  client?.release();
  await pool.end();
}
