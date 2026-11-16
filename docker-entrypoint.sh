#!/bin/sh
set -e

# Optional host UID/GID alignment (handy for bind-mounted data dirs on Linux).
PUID="${PUID:-$(id -u lexstudious)}"
PGID="${PGID:-$(id -g lexstudious)}"

# Root-only initialization: fix volume ownership, then drop privileges.
if [ "$(id -u)" -eq 0 ]; then
    if [ "${PUID}" != "0" ]; then
        groupmod -o -g "${PGID}" lexstudious 2>/dev/null || true
        usermod -o -u "${PUID}" lexstudious 2>/dev/null || true
    fi

    mkdir -p /app/server/data/uploads
    chown -R lexstudious:lexstudious /app/server/data

    # Keep runtime caches/temp files off the (possibly read-only) root fs.
    export HOME=/tmp/lexstudious
    mkdir -p "${HOME}"
    chown lexstudious:lexstudious "${HOME}"

    exec runuser -p -u lexstudious -- "$@"
fi

# Already non-root: just run.
exec "$@"
