#!/bin/sh
set -e

# Optional host UID/GID alignment (handy for bind-mounted data dirs on Linux).
PUID="${PUID:-$(id -u lexstudious)}"
PGID="${PGID:-$(id -g lexstudious)}"

# Runtime storage: prefer DATA_DIR (Fedora Docker maps host /etc/srv → /data).
DATA_DIR="${DATA_DIR:-/app/server/data}"

# Root-only initialization: fix volume ownership, then drop privileges.
if [ "$(id -u)" -eq 0 ]; then
    if [ "${PUID}" != "0" ]; then
        groupmod -o -g "${PGID}" lexstudious 2>/dev/null || true
        usermod -o -u "${PUID}" lexstudious 2>/dev/null || true
    fi

    mkdir -p "${DATA_DIR}/uploads"
    chown -R lexstudious:lexstudious "${DATA_DIR}"

    # Keep runtime caches/temp files off the (possibly read-only) root fs.
    export HOME=/tmp/lexstudious
    mkdir -p "${HOME}"
    chown lexstudious:lexstudious "${HOME}"

    export DATA_DIR
    exec runuser -p -u lexstudious -- "$@"
fi

# Already non-root: just run.
export DATA_DIR
exec "$@"
