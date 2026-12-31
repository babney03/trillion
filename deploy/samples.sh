#!/usr/bin/env bash
# Puts the two sample pages on our own free Cloudflare address, for links in sales emails.
#   deploy/samples.sh            publish both
#   deploy/samples.sh --dry-run  build the copies and stop
# Build the plumber sample first: templates/home-services/make.sh clients/demo-plumber
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd); tmp=${STAGE:-$(mktemp -d)}; base=trades-line.workers.dev
plumb=plumbing-site-sample; call=missed-call-sample
mkdir -p "$tmp/$plumb" "$tmp/$call"
cp -R "$root/clients/demo-plumber/dist/." "$tmp/$plumb/"
cp "$root/templates/missed-call/demo/." "$tmp/$call/" -R; cp "$root/templates/missed-call/flow.js" "$tmp/$call/"
# drop the parts that only do something inside a Claude artifact
sed -i -E 's#<meta name="claude:search"[^>]*>##; /self\.claude\?\.hot/d' "$tmp/$plumb/index.html"
sed -i -E "s#<meta name=\"claude:search\"#<meta name=\"description\"#; /^window\.claude\?\.hot\?\.snapshot/d; s#^window\.claude\?\.hot\?\.ready.*#boot();#; s#https://claude\.ai/artifact/TGfoQcHkrchws6z3co6Nua#https://$plumb.$base/#g" "$tmp/$call/index.html"
# made-up companies stay out of search results
for d in $plumb $call; do printf '/*\n  X-Robots-Tag: noindex\n  X-Content-Type-Options: nosniff\n' > "$tmp/$d/_headers"; done
if find "$tmp/$plumb" "$tmp/$call" -name '.*' | grep .; then echo 'Hidden files would be published'; exit 1; fi
if grep -rilF claude "$tmp" --include='*.html' --include='*.js'; then echo 'A copy still mentions Claude'; exit 1; fi
[ "${1:-}" = --dry-run ] && { echo "Ready in $tmp"; exit 0; }
mine="$root/../trades-customers/me.json"   # says which Cloudflare account is ours, if the key reaches several
[ -f "$mine" ] && export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1])).get("cloudflare",""))' "$mine")}"
wr="$root/templates/missed-call/node_modules/.bin/wrangler"; export WRANGLER_SEND_METRICS=false CI=1
# Run beside the pages, not inside them: wrangler leaves its own working files, with the
# account name in them, where it runs. preview_urls off keeps old versions unreachable.
pids=()
for d in $plumb $call; do
  work=$(mktemp -d)
  printf '{"name":"%s","compatibility_date":"2026-09-01","workers_dev":true,"preview_urls":false,"assets":{"directory":"%s"}}' "$d" "$tmp/$d" > "$work/wrangler.json"
  (cd "$work" && "$wr" deploy) & pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
