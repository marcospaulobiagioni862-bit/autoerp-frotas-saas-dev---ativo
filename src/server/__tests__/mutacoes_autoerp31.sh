#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

AUTH_FILE="src/server/auth.ts"
ENF_FILE="src/server/permissionEnforcement.ts"
GRANTS_FILE="src/server/userPermissionGrants.ts"

AUTH_BAK="$(mktemp /tmp/ae31_auth_XXXXXX.ts)"
ENF_BAK="$(mktemp /tmp/ae31_enf_XXXXXX.ts)"
GRANTS_BAK="$(mktemp /tmp/ae31_grants_XXXXXX.ts)"

AUTH_MD5_ORIG="$(md5sum "$AUTH_FILE" | awk '{print $1}')"
ENF_MD5_ORIG="$(md5sum "$ENF_FILE" | awk '{print $1}')"
GRANTS_MD5_ORIG="$(md5sum "$GRANTS_FILE" | awk '{print $1}')"

cleanup() {
  if [ -f "$AUTH_BAK" ]; then
    cat "$AUTH_BAK" > "$AUTH_FILE"
    rm -f "$AUTH_BAK"
  fi
  if [ -f "$ENF_BAK" ]; then
    cat "$ENF_BAK" > "$ENF_FILE"
    rm -f "$ENF_BAK"
  fi
  if [ -f "$GRANTS_BAK" ]; then
    cat "$GRANTS_BAK" > "$GRANTS_FILE"
    rm -f "$GRANTS_BAK"
  fi
}
trap cleanup EXIT

cp "$AUTH_FILE" "$AUTH_BAK"
cp "$ENF_FILE" "$ENF_BAK"
cp "$GRANTS_FILE" "$GRANTS_BAK"

echo "=== [BASE] ==="
npm run test:permission-grants
echo "BASE_EXIT=$?"

echo "=== [M1: cortar propagacao de isAdmin em src/server/auth.ts] ==="
node -e '
const fs = require("node:fs");
const p = "src/server/auth.ts";
let src = fs.readFileSync(p, "utf8");
const target = "isAdmin: user.isAdmin === true,";
if (!src.includes(target)) throw new Error("Target not found in auth.ts");
src = src.replace(target, "isAdmin: false,");
fs.writeFileSync(p, src, "utf8");
'
set +e
M1_OUT="$(npm run test:permission-grants 2>&1)"
M1_EXIT=$?
set -e
echo "$M1_OUT"
echo "M1_EXIT=$M1_EXIT"
cat "$AUTH_BAK" > "$AUTH_FILE"
if [ "$M1_EXIT" -eq 0 ]; then
  echo "ERRO: M1 passou verde (mutacao nao detectada!)"
  exit 1
fi
if ! echo "$M1_OUT" | grep -Fq "JWT principal deve preservar users.is_admin=true"; then
  echo "ERRO: M1 falhou pela assercao errada!"
  exit 1
fi

echo "=== [M2: inverter fallback role === ADMIN em src/server/permissionEnforcement.ts] ==="
node -e '
const fs = require("node:fs");
const p = "src/server/permissionEnforcement.ts";
let src = fs.readFileSync(p, "utf8");
const target = "if (role === '\''ADMIN'\'') return true;";
if (!src.includes(target)) throw new Error("Target not found in permissionEnforcement.ts");
src = src.replace(target, "if (role === '\''ADMIN'\'') return false;");
fs.writeFileSync(p, src, "utf8");
'
set +e
M2_OUT="$(npm run test:permission-grants 2>&1)"
M2_EXIT=$?
set -e
echo "$M2_OUT"
echo "M2_EXIT=$M2_EXIT"
cat "$ENF_BAK" > "$ENF_FILE"
if [ "$M2_EXIT" -eq 0 ]; then
  echo "ERRO: M2 passou verde (mutacao nao detectada!)"
  exit 1
fi
if ! echo "$M2_OUT" | grep -Fq "ADMIN sem curinga e com permissions=[] deve continuar admin"; then
  echo "ERRO: M2 falhou pela assercao errada!"
  exit 1
fi

echo "=== [M3: desligar retorno 403 em requireAnyPermission] ==="
node -e '
const fs = require("node:fs");
const p = "src/server/permissionEnforcement.ts";
let src = fs.readFileSync(p, "utf8");
const target = "  if (!hasAnyPermission(principal, permissionsRequired, legacyAllowedRoles)) {\n    res.status(403).json({ error: '\''Forbidden'\'' });\n    return null;\n  }";
if (!src.includes(target)) throw new Error("Target not found in permissionEnforcement.ts");
src = src.replace(target, "  if (false && !hasAnyPermission(principal, permissionsRequired, legacyAllowedRoles)) {\n    res.status(403).json({ error: '\''Forbidden'\'' });\n    return null;\n  }");
fs.writeFileSync(p, src, "utf8");
'
set +e
M3_OUT="$(npm run test:permission-grants 2>&1)"
M3_EXIT=$?
set -e
echo "$M3_OUT"
echo "M3_EXIT=$M3_EXIT"
cat "$ENF_BAK" > "$ENF_FILE"
if [ "$M3_EXIT" -eq 0 ]; then
  echo "ERRO: M3 passou verde (mutacao nao detectada!)"
  exit 1
fi
if ! echo "$M3_OUT" | grep -Fq "OPERATIONAL com permissions=[] deve retornar 403"; then
  echo "ERRO: M3 falhou pela assercao errada!"
  exit 1
fi

echo "=== [M4: reverter precedencia em userPermissionGrants.ts para deixar seed 0098 vencer explicita] ==="
node -e '
const fs = require("node:fs");
const p = "src/server/userPermissionGrants.ts";
let src = fs.readFileSync(p, "utf8");
const target = "if (hasExplicitFallback) {\n    return explicitFallback;\n  }";
if (!src.includes(target)) throw new Error("Target not found in userPermissionGrants.ts");
src = src.replace(target, "if (false && hasExplicitFallback) {\n    return explicitFallback;\n  }\n  if (rows.length > 0) {\n    return cleanPerms(rows);\n  }");
fs.writeFileSync(p, src, "utf8");
'
set +e
M4_OUT="$(npm run test:permission-grants 2>&1)"
M4_EXIT=$?
set -e
echo "$M4_OUT"
echo "M4_EXIT=$M4_EXIT"
cat "$GRANTS_BAK" > "$GRANTS_FILE"
if [ "$M4_EXIT" -eq 0 ]; then
  echo "ERRO: M4 passou verde (mutacao de precedencia nao detectada!)"
  exit 1
fi
if ! echo "$M4_OUT" | grep -Fq "Pre-0101: canary com permissions=[] nao pode herdar grants do 0098"; then
  echo "ERRO: M4 falhou pela assercao errada!"
  exit 1
fi

echo "=== [RESTAURACAO] ==="
AUTH_MD5_NOW="$(md5sum "$AUTH_FILE" | awk '{print $1}')"
ENF_MD5_NOW="$(md5sum "$ENF_FILE" | awk '{print $1}')"
GRANTS_MD5_NOW="$(md5sum "$GRANTS_FILE" | awk '{print $1}')"
if [ "$AUTH_MD5_ORIG" != "$AUTH_MD5_NOW" ] || [ "$ENF_MD5_ORIG" != "$ENF_MD5_NOW" ] || [ "$GRANTS_MD5_ORIG" != "$GRANTS_MD5_NOW" ]; then
  echo "ERRO: md5 divergente apos restauracao!"
  exit 1
fi
npm run test:permission-grants
REST_EXIT=$?
echo "REST_EXIT=$REST_EXIT auth_md5=$AUTH_MD5_NOW enf_md5=$ENF_MD5_NOW grants_md5=$GRANTS_MD5_NOW"
