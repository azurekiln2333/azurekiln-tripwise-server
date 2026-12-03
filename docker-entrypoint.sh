#!/bin/sh
set -eu

if [ "$(id -u)" = "0" ]; then
  data_dir=${DATA_DIR:-/app/data}
  mkdir -p "$data_dir"
  if ! chown -R node:node "$data_dir" 2>/dev/null; then
    echo "[entrypoint] 无法修改 $data_dir 的属主，请在宿主机执行 chown -R 1000:1000 ./data" >&2
  fi
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi

exec "$@"
