#!/usr/bin/env bash
set -Eeuo pipefail

# Instalador seguro do kit CC0 de percussao do Santo Pecado.
# Uso padrao:
#   cd /home/felipe/Projetos/site-bsp
#   bash ./instalar-kit-percussao-santo-pecado-corrigido.sh
# Opcional:
#   PROJECT_DIR=/caminho/do/projeto KIT_ARCHIVE=/caminho/kit.zip bash ./instalar-kit-percussao-santo-pecado-corrigido.sh

PROJECT_DIR="${PROJECT_DIR:-/home/felipe/Projetos/site-bsp}"
ARCHIVE="${KIT_ARCHIVE:-${PROJECT_DIR}/santo-pecado-kit-percussao-cc0-corrigido.zip}"

FILES=(
  "src/app/api/music/import-cc0-kit/route.ts"
  "src/lib/music-sample-library.ts"
  "src/components/MusicStudioAdmin.tsx"
  "docs/AMOSTRAS-PERCUSSAO-CC0.md"
)

# Hashes do pacote entregue e do MusicStudioAdmin que veio no ZIP original enviado.
# O hash-base impede sobrescrever uma versao local que tenha recebido outras alteracoes.
declare -A PACKAGE_HASH=(
  ["src/app/api/music/import-cc0-kit/route.ts"]="51520a6c4e73ab0d6bd35d7230175b1a80fdcb3965444953987034d7948db8ac"
  ["src/lib/music-sample-library.ts"]="54c46eb557ffdeaa000db622ac6bb3be2cd0de24a6e041577e6aa28cf8381e69"
  ["src/components/MusicStudioAdmin.tsx"]="6e68c3c441773c8e76b41feafef5247297db7ce803dd4e22dcf6d032dd52839f"
  ["docs/AMOSTRAS-PERCUSSAO-CC0.md"]="92012fd956a34d345b5e2b214130ae432e674df9b531ada8b3b705ed0b2cb9b6"
)
ORIGINAL_ADMIN_HASH="91d1bd963411f95ca5ce5c10ef2ff40cbfadc14494b249785f8443deedbc993c"

log()  { printf '\n\033[1;34m[kit-percussao]\033[0m %s\n' "$*"; }
warn() { printf '\n\033[1;33m[atencao]\033[0m %s\n' "$*" >&2; }
die()  { printf '\n\033[1;31m[erro]\033[0m %s\n' "$*" >&2; exit 1; }

command -v git >/dev/null 2>&1 || die "Git nao foi encontrado. Instale o Git e execute novamente."
command -v unzip >/dev/null 2>&1 || die "O comando unzip nao foi encontrado. Instale o unzip e execute novamente."
command -v sha256sum >/dev/null 2>&1 || die "sha256sum nao foi encontrado."
command -v node >/dev/null 2>&1 || die "Node.js nao foi encontrado."

[[ -d "$PROJECT_DIR" ]] || die "Pasta do projeto nao encontrada: $PROJECT_DIR"
[[ -f "$ARCHIVE" ]] || die "Nao encontrei o ZIP em: $ARCHIVE\nConfirme que santo-pecado-kit-percussao-cc0-corrigido.zip esta na raiz do projeto."
[[ -f "$PROJECT_DIR/package.json" ]] || die "Nao encontrei package.json em $PROJECT_DIR. Esta pasta parece nao ser a raiz completa do projeto."

ROOT="$(git -C "$PROJECT_DIR" rev-parse --show-toplevel 2>/dev/null)" || die "A pasta nao e um repositorio Git: $PROJECT_DIR"
[[ "$ROOT" == "$PROJECT_DIR" ]] || die "A raiz Git detectada e $ROOT, diferente da pasta informada $PROJECT_DIR. Rode o script na raiz correta."

git -C "$PROJECT_DIR" remote get-url origin >/dev/null 2>&1 || die "O repositorio nao tem um remoto 'origin'. Configure o GitHub com: git remote add origin <URL_DO_REPOSITORIO>"
BRANCH="$(git -C "$PROJECT_DIR" branch --show-current)"
[[ -n "$BRANCH" ]] || die "O Git esta em detached HEAD. Mude para uma branch antes de publicar."

log "Validando o ZIP e os arquivos que serao integrados..."
unzip -t "$ARCHIVE" >/dev/null || die "O ZIP esta corrompido ou incompleto."

TMP="$(mktemp -d)"
BACKUP="${HOME}/.local/backups/site-bsp-percussao-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP"
CHANGED=()
ORIGIN_EXISTS=()

cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

# Extrai apenas quatro caminhos explicitamente permitidos. O restante do ZIP,
# que contem uma copia ampla do projeto, nunca e aplicado sobre a pasta local.
for path in "${FILES[@]}"; do
  mkdir -p "$TMP/$(dirname "$path")"
  unzip -p "$ARCHIVE" "$path" > "$TMP/$path" || die "O arquivo $path nao existe dentro do ZIP."
  actual="$(sha256sum "$TMP/$path" | awk '{print $1}')"
  [[ "$actual" == "${PACKAGE_HASH[$path]}" ]] || die "O arquivo $path dentro do ZIP nao corresponde ao pacote validado."
done

# Verifica se os arquivos locais podem ser atualizados sem perder trabalho.
for path in "${FILES[@]}"; do
  local_file="$PROJECT_DIR/$path"
  if [[ -f "$local_file" ]]; then
    current="$(sha256sum "$local_file" | awk '{print $1}')"
    expected="${PACKAGE_HASH[$path]}"
    if [[ "$current" == "$expected" ]]; then
      log "$path ja esta na versao deste pacote; sera mantido."
    elif [[ "$path" == "src/components/MusicStudioAdmin.tsx" && "$current" == "$ORIGINAL_ADMIN_HASH" ]]; then
      : # Versao-base identificada; substituicao segura.
    else
      die "O arquivo local $path ja existe e tem alteracoes diferentes das versoes conhecidas. Nada foi sobrescrito.\nFaça uma copia/commit das suas alteracoes ou integre esse arquivo manualmente antes de executar novamente."
    fi
    ORIGIN_EXISTS+=("$path")
  else
    if [[ "$path" == "src/components/MusicStudioAdmin.tsx" ]]; then
      die "Nao encontrei o componente original src/components/MusicStudioAdmin.tsx. Nao e seguro instalar o patch sem ele."
    fi
  fi
done

# Nao misturar alteracoes ja preparadas para commit com o commit deste instalador.
if ! git -C "$PROJECT_DIR" diff --cached --quiet; then
  die "Existe conteudo ja preparado no stage do Git. Faça o commit ou git restore --staged antes de executar este script."
fi

# Recusa tocar em qualquer um dos quatro arquivos quando ja houver alteracao local.
for path in "${FILES[@]}"; do
  if ! git -C "$PROJECT_DIR" diff --quiet -- "$path"; then
    die "O Git detectou alteracoes locais em $path. Nada foi sobrescrito. Faça commit/stash ou integre manualmente."
  fi
  if ! git -C "$PROJECT_DIR" diff --cached --quiet -- "$path"; then
    die "O Git detectou alteracoes staged em $path. Nada foi sobrescrito."
  fi
done

log "Criando backup dos arquivos que serao alterados..."
for path in "${FILES[@]}"; do
  if [[ -f "$PROJECT_DIR/$path" ]]; then
    mkdir -p "$BACKUP/$(dirname "$path")"
    cp -p "$PROJECT_DIR/$path" "$BACKUP/$path"
    printf '%s\n' "$path" >> "$BACKUP/arquivos-existentes.txt"
  else
    printf '%s\n' "$path" >> "$BACKUP/arquivos-novos.txt"
  fi
done

git -C "$PROJECT_DIR" status --short > "$BACKUP/git-status-antes.txt"
printf '%s\n' "$ARCHIVE" > "$BACKUP/zip-utilizado.txt"

rollback() {
  warn "Uma verificacao falhou. Restaurando somente os arquivos tocados por este script..."
  for path in "${CHANGED[@]}"; do
    if grep -Fxq "$path" "$BACKUP/arquivos-existentes.txt" 2>/dev/null; then
      mkdir -p "$PROJECT_DIR/$(dirname "$path")"
      cp -p "$BACKUP/$path" "$PROJECT_DIR/$path"
    else
      rm -f "$PROJECT_DIR/$path"
    fi
  done
  warn "Rollback local concluido. O backup original permanece em: $BACKUP"
}

log "Aplicando os arquivos do kit (sem substituir o restante do site)..."
for path in "${FILES[@]}"; do
  local_file="$PROJECT_DIR/$path"
  if [[ -f "$local_file" ]] && cmp -s "$TMP/$path" "$local_file"; then
    continue
  fi
  install -D -m 0644 "$TMP/$path" "$local_file"
  CHANGED+=("$path")
done

if [[ ${#CHANGED[@]} -eq 0 ]]; then
  log "Os quatro arquivos ja estao exatamente instalados. Nenhuma alteracao ou commit foi necessario."
  log "Backup/verificacao: $BACKUP"
  exit 0
fi

log "Checando espacos, conflitos e formatacao do diff..."
if ! git -C "$PROJECT_DIR" diff --check -- "${FILES[@]}"; then
  rollback
  die "git diff --check encontrou problemas."
fi

# Detecta o gerenciador pelo lockfile, sem modificar package.json ou lockfiles.
if [[ -f "$PROJECT_DIR/pnpm-lock.yaml" ]]; then
  PM="pnpm"
elif [[ -f "$PROJECT_DIR/yarn.lock" ]]; then
  PM="yarn"
elif [[ -f "$PROJECT_DIR/bun.lock" || -f "$PROJECT_DIR/bun.lockb" ]]; then
  PM="bun"
else
  PM="npm"
fi
command -v "$PM" >/dev/null 2>&1 || { rollback; die "O projeto usa $PM, mas esse comando nao esta instalado."; }

has_script() {
  node - "$PROJECT_DIR/package.json" "$1" <<'NODE'
const fs = require('fs');
const pkg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
process.exit(pkg.scripts && pkg.scripts[process.argv[3]] ? 0 : 1);
NODE
}

run_script() {
  local name="$1"
  if has_script "$name"; then
    log "Executando: $PM run $name"
    if ! (cd "$PROJECT_DIR" && NEXT_TELEMETRY_DISABLED=1 "$PM" run "$name"); then
      rollback
      die "A verificacao '$name' falhou. Nenhum commit foi criado nem enviado ao GitHub."
    fi
  else
    warn "package.json nao define o script '$name'; verificacao ignorada."
  fi
}

# Roda apenas scripts que ja existem no package.json do proprio projeto.
run_script "typecheck"

# O lint global atual tambem acusa problemas preexistentes em arquivos que
# esta integracao nao altera (por exemplo, eventos/leitor/page.tsx e Header.tsx).
# Primeiro preservamos o diagnostico completo; se falhar, validamos isoladamente
# todos os arquivos TypeScript da integracao e so prosseguimos se estiverem limpos.
run_lint() {
  if ! has_script "lint"; then
    warn "package.json nao define o script 'lint'; verificacao ignorada."
    return 0
  fi

  log "Executando: $PM run lint"
  if (cd "$PROJECT_DIR" && NEXT_TELEMETRY_DISABLED=1 "$PM" run lint); then
    return 0
  fi

  warn "O lint global encontrou erros. Vou separar os arquivos desta integracao dos erros preexistentes do restante do projeto."
  local eslint_bin="$PROJECT_DIR/node_modules/.bin/eslint"
  [[ -x "$eslint_bin" ]] || { rollback; die "O lint global falhou e nao encontrei node_modules/.bin/eslint para validar os arquivos alterados isoladamente."; }

  log "Executando ESLint somente nos arquivos da integracao..."
  if ! (cd "$PROJECT_DIR" && "$eslint_bin" \
    "src/app/api/music/import-cc0-kit/route.ts" \
    "src/lib/music-sample-library.ts" \
    "src/components/MusicStudioAdmin.tsx"); then
    rollback
    die "O ESLint encontrou erros nos arquivos da integracao. Nenhum commit foi criado nem enviado ao GitHub."
  fi

  warn "Os arquivos da integracao passaram no ESLint. Os erros do lint global estao em arquivos fora deste patch; eles permanecem intactos e nao impedirao esta publicacao."
}

run_lint
run_script "test"
run_script "build"

# Confere que o patch local continua restrito aos arquivos previstos.
git -C "$PROJECT_DIR" add -- "${FILES[@]}"
mapfile -t STAGED_FILES < <(git -C "$PROJECT_DIR" diff --cached --name-only | sort)
mapfile -t EXPECTED_FILES < <(printf '%s\n' "${CHANGED[@]}" | sort)
if [[ "${STAGED_FILES[*]}" != "${EXPECTED_FILES[*]}" ]]; then
  git -C "$PROJECT_DIR" reset --quiet -- "${FILES[@]}" || true
  rollback
  die "O stage do Git nao corresponde exatamente aos arquivos instalados. Commit cancelado."
fi

log "Criando commit na branch $BRANCH..."
if ! git -C "$PROJECT_DIR" commit -m "feat: adiciona kit de percussao real CC0 ao estudio"; then
  git -C "$PROJECT_DIR" reset --quiet -- "${FILES[@]}" || true
  rollback
  die "Nao foi possivel criar o commit. Nenhum push foi feito."
fi

log "Enviando o commit para o GitHub (origin/$BRANCH)..."
if ! git -C "$PROJECT_DIR" push -u origin HEAD; then
  warn "O commit foi criado localmente, mas o push falhou. Nao foi usado force push."
  warn "Verifique a autenticacao e se a branch remota recebeu commits novos. Depois rode: git push -u origin HEAD"
  warn "Commit local e backup preservados."
  exit 2
fi

log "Integracao publicada com sucesso."
printf '\nArquivos integrados:\n'
for path in "${CHANGED[@]}"; do printf '  - %s\n' "$path"; done
printf '\nBackup local: %s\n' "$BACKUP"
printf '\nPROXIMO PASSO PARA GRAVAR OS SONS NO BANCO:\n'
printf '  1. Aguarde a implantacao do site publicada pelo seu provedor.\n'
printf '  2. Entre com uma conta autorizada como administradora.\n'
printf '  3. Abra Configuracoes > Estudio musical ( /configuracoes?aba=estudio ).\n'
printf '  4. Na aba Publicos, clique em "Importar bateria real".\n'
printf 'A importacao no PostgreSQL exige essa sessao administrativa; este script nao acessa nem altera credenciais do banco.\n'
