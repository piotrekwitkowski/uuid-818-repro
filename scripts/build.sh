#!/usr/bin/env bash
set -euo pipefail

# Build cwr.js from a pinned aws-rum-web commit using esbuild.
# Default: 493469e (the PR #818 merge commit on aws-observability/aws-rum-web main).
# Override: COMMIT=<sha> ./scripts/build.sh

COMMIT="${COMMIT:-493469e388421dd0f84abcd872d6328c543885b6}"
REPO="${REPO:-https://github.com/aws-observability/aws-rum-web.git}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/.tmp-aws-rum-web"
OUT="$ROOT/bundle"

echo "→ Building cwr.js from $REPO @ $COMMIT (via esbuild)"
echo "  workspace: $WORK"
echo "  output:    $OUT/cwr.js"
echo

rm -rf "$WORK"
git clone --quiet "$REPO" "$WORK"
git -C "$WORK" checkout --quiet "$COMMIT"

(
    cd "$WORK"
    npm ci --no-audit --no-fund
)

mkdir -p "$OUT"

# Aliases mirror packages/web/webpack/webpack.common.js:
#   - web-core / web-slim → workspace source (workspaces aren't built)
#   - @rrweb/record       → rrweb's ESM source (matches what the CDN bundle ships)
npx --yes esbuild "$WORK/packages/web/src/index-browser.ts" \
    --bundle \
    --format=iife \
    --target=es2017 \
    --minify \
    --sourcemap \
    --tsconfig="$WORK/packages/web/tsconfig.es.json" \
    --alias:@aws-rum/web-core="$WORK/packages/core/src" \
    --alias:@aws-rum/web-slim="$WORK/packages/slim/src" \
    --alias:@rrweb/record="$WORK/node_modules/rrweb/es/rrweb/packages/rrweb/src/index.js" \
    --outfile="$OUT/cwr.js" \
    --log-level=warning

echo
echo "✔ cwr.js built (commit $COMMIT)"
ls -la "$OUT/cwr.js" "$OUT/cwr.js.map" 2>/dev/null
