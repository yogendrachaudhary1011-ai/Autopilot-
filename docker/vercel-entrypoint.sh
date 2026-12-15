#!/usr/bin/env bash
set -euo pipefail

if [[ "${VERCEL:-}" == "1" ]]; then
    exec php artisan octane:start \
        --server=frankenphp \
        --host=0.0.0.0 \
        --admin-port="${OCTANE_ADMIN_PORT:-2019}" \
        --port="${PORT:-8080}"
fi

exec supervisord -c /etc/supervisor/laravel.conf
