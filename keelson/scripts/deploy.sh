#!/usr/bin/env bash
# Build, check, deploy a free preview, test it, then (with --prod) go live.
#
#   scripts/deploy.sh          preview only (free: previews cost no credits)
#   scripts/deploy.sh --prod   preview, then production if every check passes
#
# A production deploy costs 15 Netlify credits on the free plan. Do one per
# batch of changes, never to test something: test on the preview.
set -euo pipefail
cd "$(dirname "$0")/.."
SITE=acc0dd7c-e7ae-43bb-92e5-be76704274b9
export NETLIFY_AUTH_TOKEN="${NETLIFY_AUTH_TOKEN:-nfp_placeholder_token_proxy_injects}"
NL="npx -y netlify-cli@latest"

echo "== Type check and build"
npx tsc --noEmit
npx tsc --noEmit --allowImportingTsExtensions --module nodenext --moduleResolution nodenext --target es2022 --strict --skipLibCheck --types node netlify/functions/*.mts
npm run build >/dev/null
test -f out/index.html && test -f out/help/index.html

echo "== Preview deploy"
$NL link --id "$SITE" >/dev/null 2>&1 || true
PREVIEW=$($NL deploy --no-build --dir out --functions netlify/functions --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).deploy_url))')
echo "Preview: $PREVIEW"

echo "== Checks on the preview"
node scripts/smoke.mjs "$PREVIEW"

if [ "${1:-}" != "--prod" ]; then
  echo "Preview only. Run with --prod to go live."
  exit 0
fi

echo "== Production deploy"
$NL deploy --no-build --prod --dir out --functions netlify/functions --json >/dev/null
echo "== Checks on the live site"
node scripts/smoke.mjs https://keelson-sms.netlify.app
echo "Live: https://keelson-sms.netlify.app"
