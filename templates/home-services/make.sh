#!/usr/bin/env bash
# One command from a client's settings to a finished, checked site (about a minute).
#   templates/home-services/make.sh clients/<name>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); client=$(cd "$1" && pwd); shots=${2:-$(mktemp -d)}; mkdir -p "$shots"
node "$here/build.mjs" "$client/site.json"
# the still pictures carry this client's colours and van lettering
draw() { node "$here/model/stills.mjs" "$client/dist" "$client/dist/assets" "$@"; }
draw dusk street heater kitchen heating valve sink > "$shots/stills-1.log" 2>&1 & a=$!
draw bathroom drains morning whole van night > "$shots/stills-2.log" 2>&1 & b=$!
wait $a && wait $b || { echo "Still pictures failed, see $shots"; exit 1; }
pids=(); for k in desk phone calm; do SHOTS="$shots" node "$here/check.cjs" "$client/dist" $k > "$shots/$k.txt" 2>&1 & pids+=($!); done
bad=0; for p in "${pids[@]}"; do wait "$p" || bad=1; done
grep -hE 'FAIL|INFO|Error' "$shots"/*.txt || true; echo "$(cat "$shots"/*.txt | grep -c PASS) checks passed"
echo "Pictures: $shots"; exit $bad
