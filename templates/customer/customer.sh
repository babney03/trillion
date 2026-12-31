#!/usr/bin/env bash
# Everything for one customer, from "yes" to live. See README.md.
here=$(cd "$(dirname "$0")" && pwd); export NODE_USE_ENV_PROXY=1 NODE_NO_WARNINGS=1 NODE_PATH="${NODE_PATH:-$(npm root -g)}"
exec node "$here/customer.mjs" "$@"
