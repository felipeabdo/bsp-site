import dotenv from "dotenv";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";

dotenv.config({ path: ".env.local" });
if (!process.env.DATABASE_URL) dotenv.config();
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL não encontrado. Verifique seu .env.local.");
  process.exit(1);
}

const sql = await readFile(new URL("../drizzle/0010_oficina_conciliacao.sql", import.meta.url), "utf8");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  await pool.query(sql);
  console.log("Tabela de pagadores lembrados da oficina criada/verificada com sucesso.");
} catch (error) {
  console.error("Não foi possível preparar a conciliação da oficina:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
