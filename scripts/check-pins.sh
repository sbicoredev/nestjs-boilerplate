#!/usr/bin/env bash
# Verifies that every place that pins the Node.js / pnpm version agrees.
#
# The single source of truth is `.node-version` (Node) and the `packageManager`
# field of package.json (pnpm). Everything else is checked against them:
#   package.json "engines", the Dockerfile ARGs, .github/workflows/ci.yaml
#   and the README.
#
#   scripts/check-pins.sh             files only (used by CI)
#   scripts/check-pins.sh --runtime   also compare the installed node / pnpm
#                                     with the pins (used by `make doctor`)
set -euo pipefail
cd "$(dirname "$0")/.."

fail=0
ok()   { printf '  \033[32mok\033[0m   %s\n' "$1"; }
bad()  { printf '  \033[31mFAIL\033[0m %s\n' "$1"; fail=1; }
check() { # label, actual, expected
  if [ "$2" = "$3" ]; then ok "$1 = $3"; else bad "$1 is '$2', expected '$3'"; fi
}

node_pin=$(tr -d '[:space:]' < .node-version)
pnpm_pin=$(sed -n 's/.*"packageManager": *"pnpm@\([^"+]*\).*/\1/p' package.json)
[ -n "$node_pin" ] || { echo "empty .node-version" >&2; exit 2; }
[ -n "$pnpm_pin" ] || { echo "no packageManager (pnpm@x.y.z) in package.json" >&2; exit 2; }

echo "Pins: node $node_pin (.node-version), pnpm $pnpm_pin (package.json packageManager)"

check 'package.json engines.node' \
  "$(sed -n 's/.*"node": *"\([^"]*\)".*/\1/p' package.json | head -1)" ">=$node_pin"
check 'package.json engines.pnpm' \
  "$(sed -n 's/.*"pnpm": *"\(>=[^"]*\)".*/\1/p' package.json | head -1)" ">=$pnpm_pin"
check 'Dockerfile ARG NODE_VERSION' \
  "$(sed -n 's/^ARG NODE_VERSION=\(.*\)$/\1/p' Dockerfile)" "$node_pin"
check 'Dockerfile ARG PNPM_VERSION' \
  "$(sed -n 's/^ARG PNPM_VERSION=\(.*\)$/\1/p' Dockerfile)" "$pnpm_pin"
check 'ci.yaml env NODE_VERSION' \
  "$(sed -n 's/^  NODE_VERSION: *"\{0,1\}\([0-9.]*\)"\{0,1\} *$/\1/p' .github/workflows/ci.yaml)" "$node_pin"
check 'ci.yaml env PNPM_VERSION' \
  "$(sed -n 's/^  PNPM_VERSION: *"\{0,1\}\([0-9.]*\)"\{0,1\} *$/\1/p' .github/workflows/ci.yaml)" "$pnpm_pin"

if [ -f README.md ]; then
  # Every "Node.js x.y.z" / "node-x.y.z" mention in the README must be the pin.
  readme_versions=$( { grep -oE 'Node\.js[ -]+v?[0-9]+\.[0-9]+\.[0-9]+|node-[0-9]+\.[0-9]+\.[0-9]+' README.md || true; } \
    | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | sort -u | tr '\n' ' ' | sed 's/ $//' || true)
  if [ -z "$readme_versions" ]; then
    bad "README does not state the pinned Node.js version ($node_pin)"
  else
    check 'README Node version(s)' "$readme_versions" "$node_pin"
  fi
fi

if [ "${1:-}" = "--runtime" ]; then
  echo "Installed toolchain:"
  check 'node -v' "$(node -v 2>/dev/null | sed 's/^v//')" "$node_pin"
  check 'pnpm -v' "$(pnpm -v 2>/dev/null)" "$pnpm_pin"
fi

if [ "$fail" -ne 0 ]; then
  echo "Version pins disagree. Update them together (see docs/reference/configuration-files.md)." >&2
  exit 1
fi
echo "All pins agree."
