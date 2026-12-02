#!/usr/bin/env bash
set -euo pipefail
node --version
for script in web/assets/*.js; do
  node --check "$script"
done
npm test
