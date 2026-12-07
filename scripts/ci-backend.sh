#!/usr/bin/env bash
set -euo pipefail
node --version
for script in web/assets/*.js; do
  node --check "$script"
done
# 逐个文件跑，卡住的文件会带超时与日志失败，而不是让整个作业静默超时。
node scripts/ci-test-files.js
node scripts/smoke.js