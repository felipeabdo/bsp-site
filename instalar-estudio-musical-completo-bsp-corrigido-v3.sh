#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="${1:-$PWD}"
ZIP_NAME="bsp-estudio-musical-completo-v1.0.3.zip"
ZIP_PATH="$ROOT/$ZIP_NAME"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$HOME/.local/backups/site-bsp-estudio-completo-$TIMESTAMP"
TMP="$(mktemp -d)"
APPLIED=0
COMPLETED=0
PATCH_PATHS=()

log() { printf '\n[estudio-bsp] %s\n' "$*"; }
warn() { printf '\n[atencao] %s\n' "$*" >&2; }
fail() { printf '\n[erro] %s\n' "$*" >&2; exit 1; }

rollback() {
  local rel
  for rel in "${PATCH_PATHS[@]}"; do
    if [[ -f "$BACKUP/$rel" ]]; then
      mkdir -p "$ROOT/$(dirname "$rel")"
      cp -a "$BACKUP/$rel" "$ROOT/$rel"
    else
      rm -f "$ROOT/$rel"
    fi
  done
}

finish() {
  local status=$?
  if [[ $status -ne 0 && $APPLIED -eq 1 && $COMPLETED -eq 0 ]]; then
    warn "Uma etapa falhou. Restaurando somente os arquivos tocados pelo instalador..."
    rollback
    log "Rollback concluido. Backup preservado em: $BACKUP"
  fi
  rm -rf "$TMP"
  exit "$status"
}
trap finish EXIT

[[ -d "$ROOT" ]] || fail "Pasta do projeto nao encontrada: $ROOT"
ROOT="$(cd "$ROOT" && pwd)"
[[ -f "$ROOT/package.json" ]] || fail "Nao encontrei package.json em $ROOT. Passe a raiz correta do projeto como primeiro argumento."
[[ -f "$ROOT/src/components/MusicStudioAdmin.tsx" ]] || fail "Nao encontrei src/components/MusicStudioAdmin.tsx. Este script precisa ser executado na raiz do site BSP."
[[ -f "$ZIP_PATH" ]] || fail "Nao encontrei $ZIP_NAME na raiz do projeto. Coloque o ZIP e este script lado a lado."
command -v unzip >/dev/null 2>&1 || fail "O comando unzip nao esta instalado."

log "Validando o pacote e seus caminhos..."
while IFS= read -r entry; do
  [[ -n "$entry" ]] || continue
  [[ "$entry" != /* && "$entry" != *".."* ]] || fail "Caminho inseguro no ZIP: $entry"
  [[ "$entry" == src/* || "$entry" == docs/* ]] || fail "O ZIP contem um caminho inesperado: $entry"
done < <(unzip -Z1 "$ZIP_PATH")
unzip -q "$ZIP_PATH" -d "$TMP"
[[ -d "$TMP/src" && -f "$TMP/src/components/MusicCompositionStudio.tsx" ]] || fail "O ZIP nao contem os arquivos esperados do compositor."
[[ -f "$TMP/src/db/migrations/0003_music_audiences_and_full_compositions.sql" ]] || fail "A migracao SQL nao foi encontrada dentro do ZIP."

# Guard against accidentally installing an older ZIP. This was the cause of
# the repeated nullable-user TypeScript error in compositions/route.ts.
ROUTE="$TMP/src/app/api/music/compositions/route.ts"
[[ -f "$ROUTE" ]] || fail "A rota de composicoes nao esta no pacote."
node - "$ROUTE" "$TMP/docs/ESTUDIO-MUSICAL-COMPLETO.md" <<'NODE'
const fs = require('fs');
const route = fs.readFileSync(process.argv[2], 'utf8');
const docs = fs.readFileSync(process.argv[3], 'utf8');
if (!docs.includes('atualização 1.0.3')) {
  console.error('O ZIP nao e a versao 1.0.3 esperada. Baixe novamente o pacote corrigido.');
  process.exit(1);
}
const post = route.slice(route.indexOf('export async function POST'));
const userGuard = post.indexOf('if (!user)');
const adminGuard = post.indexOf('if (!isMusicAdmin(user))');
const memberUse = post.indexOf('createdBy: user.memberId');
if (userGuard < 0 || adminGuard < 0 || memberUse < 0 || !(userGuard < adminGuard && adminGuard < memberUse)) {
  console.error('A rota POST ainda nao verifica explicitamente a sessao antes de usar user.memberId.');
  process.exit(1);
}
NODE

mapfile -t PATCH_PATHS < <(cd "$TMP" && find src docs -type f -print | sort)
((${#PATCH_PATHS[@]} > 0)) || fail "O pacote nao contem arquivos para instalar."

log "Criando backup dos arquivos que serao substituidos..."
mkdir -p "$BACKUP"
for rel in "${PATCH_PATHS[@]}"; do
  if [[ -f "$ROOT/$rel" ]]; then
    mkdir -p "$BACKUP/$(dirname "$rel")"
    cp -a "$ROOT/$rel" "$BACKUP/$rel"
  fi
done

# Mark before the copy loop so a partial copy failure is also rolled back.
APPLIED=1
log "Aplicando a atualizacao do estudio, preservando os demais arquivos..."
for rel in "${PATCH_PATHS[@]}"; do
  mkdir -p "$ROOT/$(dirname "$rel")"
  cp -a "$TMP/$rel" "$ROOT/$rel"
done

has_npm_script() {
  node -e 'const p=require(process.argv[1]); process.exit(p.scripts && p.scripts[process.argv[2]] ? 0 : 1)' "$ROOT/package.json" "$1"
}

log "Executando verificacao de TypeScript..."
if has_npm_script typecheck; then
  (cd "$ROOT" && npm run typecheck)
elif [[ -x "$ROOT/node_modules/.bin/tsc" ]]; then
  (cd "$ROOT" && ./node_modules/.bin/tsc --noEmit)
else
  warn "Nao encontrei typecheck nem TypeScript local; esta verificacao foi ignorada."
fi

log "Executando lint somente nos arquivos desta atualizacao..."
LINT_FILES=()
for rel in "${PATCH_PATHS[@]}"; do
  case "$rel" in
    *.ts|*.tsx) [[ -f "$ROOT/$rel" ]] && LINT_FILES+=("$rel") ;;
  esac
done
if [[ -x "$ROOT/node_modules/.bin/eslint" ]]; then
  (cd "$ROOT" && ./node_modules/.bin/eslint "${LINT_FILES[@]}")
else
  warn "Nao encontrei ESLint local; lint direcionado foi ignorado."
fi

if [[ "${BSP_RUN_BUILD:-0}" == "1" ]]; then
  if has_npm_script build; then
    log "Executando build porque BSP_RUN_BUILD=1..."
    (cd "$ROOT" && npm run build)
  else
    warn "BSP_RUN_BUILD=1, mas nao existe script build no package.json."
  fi
fi

# Find DATABASE_URL without sourcing the user's .env as shell code.
DB_URL="${DATABASE_URL:-}"
if [[ -z "$DB_URL" ]]; then
  DB_URL="$(node - "$ROOT" <<'NODE'
const fs = require('fs');
const path = require('path');
const root = process.argv[2];
for (const filename of ['.env.local', '.env', '.env.production', '.env.development']) {
  const full = path.join(root, filename);
  if (!fs.existsSync(full)) continue;
  const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\s*(?:export\s+)?DATABASE_URL\s*=\s*(.*?)\s*$/);
    if (!match || !match[1] || match[1].startsWith('#')) continue;
    let value = match[1];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.stdout.write(value);
    process.exit(0);
  }
}
NODE
)"
fi

if [[ -n "$DB_URL" ]] && command -v psql >/dev/null 2>&1; then
  printf '\nA migracao do banco e necessaria para ativar a separacao Oficina/Profissional e salvar composicoes.\n'
  read -r -p "Aplicar agora a migracao 0003 neste banco? [s/N] " APPLY_DB
  if [[ "$APPLY_DB" =~ ^[sS]([iI][mM])?$ ]]; then
    log "Aplicando migracao SQL..."
    psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$ROOT/src/db/migrations/0003_music_audiences_and_full_compositions.sql"
  else
    warn "Migracao nao aplicada. Execute-a antes de usar os envios categorizados e salvar composicoes."
  fi
else
  warn "Nao encontrei DATABASE_URL utilizavel e/ou psql. A migracao foi copiada, mas ainda precisa ser aplicada ao PostgreSQL."
fi

COMPLETED=1
log "Atualizacao 1.0.3 aplicada. Backup: $BACKUP"
log "Arquivos de codigo instalados: ${#PATCH_PATHS[@]}"
if git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  printf '\nEstado do Git apos a atualizacao:\n'
  git -C "$ROOT" status --short
  printf '\nNenhum commit ou push foi realizado. Revise as alteracoes antes de publica-las.\n'
fi
printf '\nProximo passo: abra Configuracoes > Estudio musical e teste a aba Compor musica inteira.\n'
