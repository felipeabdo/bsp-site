import dotenv from "dotenv";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { Pool } from "pg";

dotenv.config({ path: ".env.local" });
if (!process.env.DATABASE_URL) dotenv.config();
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL não encontrado em .env.local.");

const dryPath = resolve(process.argv[2] ?? "");
const dragPath = resolve(process.argv[3] ?? "");
if (!process.argv[2] || !process.argv[3]) {
  throw new Error("Uso: node scripts/import-reco-reco-samples.mjs <1 tempo curto seco.wav> <2 tempos arrastado.wav>");
}

function inspectWav(buffer, label) {
  const container = buffer.toString("ascii", 0, 4);
  if (buffer.length < 44 || (container !== "RIFF" && container !== "RF64") || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error(`${label} não é um WAV RIFF/RF64 válido.`);
  }
  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let byteRate = 0;
  let dataBytes = 0;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    const effectiveSize = container === "RF64" && id === "data" && size === 0xffffffff
      ? buffer.length - body
      : size;
    if (body + effectiveSize > buffer.length) break;
    if (id === "fmt " && effectiveSize >= 16) {
      channels = buffer.readUInt16LE(body + 2);
      sampleRate = buffer.readUInt32LE(body + 4);
      byteRate = buffer.readUInt32LE(body + 8);
      bitsPerSample = buffer.readUInt16LE(body + 14);
    } else if (id === "data") dataBytes += effectiveSize;
    offset = body + effectiveSize + (effectiveSize % 2);
  }
  const bytesPerSecond = byteRate || sampleRate * channels * (bitsPerSample / 8);
  const duration = bytesPerSecond > 0 ? dataBytes / bytesPerSecond : 0;
  if (!sampleRate || !channels || !dataBytes || !duration) throw new Error(`${label}: não consegui ler os metadados PCM do WAV.`);
  return { sampleRate, channels, bitsPerSample, duration };
}

const [dry, drag] = await Promise.all([readFile(dryPath), readFile(dragPath)]);
const [dryInfo, dragInfo] = [inspectWav(dry, basename(dryPath)), inspectWav(drag, basename(dragPath))];
const [dryStat, dragStat] = await Promise.all([stat(dryPath), stat(dragPath)]);
console.log("Gravação seca:", { bytes: dryStat.size, ...dryInfo });
console.log("Gravação arrastada:", { bytes: dragStat.size, ...dragInfo });
if (dryStat.size > 5 * 1024 * 1024 || dragStat.size > 5 * 1024 * 1024) {
  throw new Error("Cada sample precisa ter até 5 MB, limite da biblioteca de áudio do BSP.");
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const client = await pool.connect();
try {
  const backupDir = resolve(process.env.RECO_BACKUP_DIR ?? ".backups/reco-reco-samples");
  await mkdir(backupDir, { recursive: true });
  const previousSamples = await client.query(`
    SELECT voice, slot_id, sample_data, sample_mime, sample_name, updated_at
    FROM music_sound_samples
    WHERE voice = 'guira' AND slot_id IN ('sound-1', 'sound-2')
    ORDER BY slot_id
  `);
  const databaseBackupPath = resolve(backupDir, `samples-before-import-${new Date().toISOString().replaceAll(":", "-")}.json`);
  await writeFile(databaseBackupPath, JSON.stringify({ voice: "guira", samples: previousSamples.rows }, null, 2), { mode: 0o600 });
  console.log(`Backup dos samples anteriores: ${databaseBackupPath}`);
  await client.query("BEGIN");
  await client.query(`
    INSERT INTO music_sound_samples (voice, slot_id, sample_data, sample_mime, sample_name, updated_at)
    VALUES ('guira', 'sound-1', $1, 'audio/wav', $2, NOW())
    ON CONFLICT (voice, slot_id) DO UPDATE SET
      sample_data = EXCLUDED.sample_data,
      sample_mime = EXCLUDED.sample_mime,
      sample_name = EXCLUDED.sample_name,
      updated_at = NOW()
  `, [dry.toString("base64"), "Reco-reco BSP · 1 tempo curto seco"]);
  await client.query(`
    INSERT INTO music_sound_samples (voice, slot_id, sample_data, sample_mime, sample_name, updated_at)
    VALUES ('guira', 'sound-2', $1, 'audio/wav', $2, NOW())
    ON CONFLICT (voice, slot_id) DO UPDATE SET
      sample_data = EXCLUDED.sample_data,
      sample_mime = EXCLUDED.sample_mime,
      sample_name = EXCLUDED.sample_name,
      updated_at = NOW()
  `, [drag.toString("base64"), "Reco-reco BSP · 2 tempos arrastado"]);
  await client.query("COMMIT");
  console.log("Samples importados em guira/sound-1 (seco) e guira/sound-2 (arrastado).");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  client.release();
  await pool.end();
}
