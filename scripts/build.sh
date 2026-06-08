#!/usr/bin/env bash
set -euo pipefail

# Build cwr.js from a pinned aws-rum-web commit.
# Default: 9ca1fcf (the PR #818 merge commit).
# Override: COMMIT=<sha> ./scripts/build.sh

COMMIT="${COMMIT:-9ca1fcf9645e38cf1c8341f4138b30c17702c8af}"
REPO="${REPO:-https://github.com/aws-observability/aws-rum-web.git}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/.tmp-aws-rum-web"
OUT="$ROOT/bundle"

echo "→ Building cwr.js from $REPO @ $COMMIT"
echo "  workspace: $WORK"
echo "  output:    $OUT/cwr.js"
echo

rm -rf "$WORK"
git clone --quiet "$REPO" "$WORK"
git -C "$WORK" checkout --quiet "$COMMIT"

(
    cd "$WORK"
    npm ci --no-audit --no-fund
    npx webpack --config packages/web/webpack/webpack.prod.js
)

mkdir -p "$OUT"
cp "$WORK/packages/web/build/assets/cwr.js" "$OUT/cwr.js"
[ -f "$WORK/packages/web/build/assets/cwr.js.map" ] && cp "$WORK/packages/web/build/assets/cwr.js.map" "$OUT/cwr.js.map"

echo
echo "✔ cwr.js built (commit $COMMIT)"
ls -la "$OUT/cwr.js" "$OUT/cwr.js.map" 2>/dev/null
