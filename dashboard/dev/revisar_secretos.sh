#!/usr/bin/env bash
# =====================================================================
# revisar_secretos.sh  Revisa que el dashboard no traiga llaves,
# contraseñas, el TOPIC_PREFIX real ni llamadas que escriban en la API.
#
# Uso (desde la raíz del repo, después de npm run build para revisar dist/):
#   bash dashboard/dev/revisar_secretos.sh
#   TOPIC_PREFIX_REAL='...' bash dashboard/dev/revisar_secretos.sh   # opcional
#
# Con TOPIC_PREFIX_REAL busca ese texto exacto y solo imprime cuántas veces
# aparece (nunca el valor). Sale con 1 si encuentra algo.
# =====================================================================
set -uo pipefail
DASH="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$DASH"

HALLAZGOS=0
falla() { echo "  [FALLA] $1"; HALLAZGOS=$((HALLAZGOS + 1)); }
pasa() { echo "  [PASA]  $1"; }

# Código propio que se publica
FUENTES=(src index.html vite.config.js vercel.json package.json .env.example)
# Lo que de verdad se sirve en Vercel (incluye las bibliotecas)
PUBLICADO=()
[ -d dist ] && PUBLICADO=(dist) || echo "  (no hay dist/: corre npm run build para revisarlo también)"

buscar() { # buscar <regex> <rutas...>  → imprime archivo:línea sin el contenido
  local patron="$1"; shift
  grep -rInE --exclude-dir=node_modules "$patron" "$@" 2>/dev/null | cut -d: -f1,2
}

echo "Revisando $DASH"

r="$(buscar '[Xx]-[Aa][Pp][Ii]-[Kk][Ee][Yy]|API_KEY' "${FUENTES[@]}" ${PUBLICADO[@]+"${PUBLICADO[@]}"})"
[ -n "$r" ] && falla "menciones de X-API-Key / API_KEY: $r" || pasa "sin X-API-Key ni API_KEY"

r="$(buscar '(password|passwd|contrase(ñ|n)a|secret|token)["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"']{4,}' "${FUENTES[@]}")"
[ -n "$r" ] && falla "posibles contraseñas o tokens asignados: $r" || pasa "sin contraseñas ni tokens asignados"

r="$(buscar '\b(POST|PUT|PATCH|DELETE)\b' src)"
[ -n "$r" ] && falla "métodos que escriben en src/: $r" || pasa "src/ solo usa GET"

r="$(grep -rhoiE --exclude-dir=node_modules 'thermaguard-[a-z0-9]+' "${FUENTES[@]}" ${PUBLICADO[@]+"${PUBLICADO[@]}"} 2>/dev/null \
     | grep -viE '^thermaguard-(xxxx|dashboard|iot)$' | sort -u | wc -l | tr -d ' ')"
[ "$r" != "0" ] && falla "$r texto(s) tipo thermaguard-<clave> distintos de thermaguard-XXXX" || pasa "sin prefijos thermaguard-<clave>"

if [ -n "${TOPIC_PREFIX_REAL:-}" ]; then
  n="$(grep -rFo --exclude-dir=node_modules -- "$TOPIC_PREFIX_REAL" . 2>/dev/null | wc -l | tr -d ' ')"
  [ "$n" != "0" ] && falla "el TOPIC_PREFIX real aparece $n vez/veces en dashboard/" || pasa "el TOPIC_PREFIX real no aparece en dashboard/"
else
  echo "  (sin TOPIC_PREFIX_REAL: no se buscó el valor exacto)"
fi

r="$(grep -nE '^(DEV_ADMIN_PASSWORD|DEV_DB_PASSWORD|DEV_API_KEY)=.+' dev/.env.dev.example | cut -d: -f1)"
[ -n "$r" ] && falla "dev/.env.dev.example trae valores en las líneas $r" || pasa "dev/.env.dev.example sin valores"

if git -C "$DASH" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  git -C "$DASH" check-ignore -q dev/.env.dev && pasa "dev/.env.dev está ignorado por git" || falla "dev/.env.dev NO está ignorado por git"
  r="$(git -C "$DASH" ls-files --cached --others --exclude-standard | grep -E '(^|/)\.env($|\.)' | grep -vE '\.example$')"
  [ -n "$r" ] && falla "archivos .env que git subiría: $r" || pasa "ningún .env real se subiría"
fi

echo
if [ "$HALLAZGOS" -eq 0 ]; then echo "RESULTADO: sin hallazgos"; exit 0; fi
echo "RESULTADO: $HALLAZGOS hallazgo(s)"; exit 1
