#!/bin/bash

# Fail fast
set -e

# Check if a new revision hash is provided
if [ "$#" -ne 1 ]; then
    echo "Usage: $0 new_rev_hash"
    exit 1
fi

new_rev=$1
short_rev=$(echo "$new_rev" | cut -c 1-7)

# Update the @biomejs/wasm-web version that the website and the playground server share
wasm_url="https://pkg.pr.new/@biomejs/wasm-web@$short_rev"
sed -E "s|^(  \"@biomejs/wasm-web\": ).*$|\1$wasm_url|" pnpm-workspace.yaml > pnpm-workspace.yaml.tmp && mv pnpm-workspace.yaml.tmp pnpm-workspace.yaml
grep -qF "$wasm_url" pnpm-workspace.yaml

# Install dependencies
pnpm install --no-frozen-lockfile

echo "Playground updated to $new_rev."
