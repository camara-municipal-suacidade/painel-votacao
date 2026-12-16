#!/usr/bin/env bash
# Faz uma cópia de segurança do banco de dados na pasta backups/.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
ARQ="backups/plenario-$(date +%Y-%m-%d_%H-%M).sql"
docker compose exec -T db pg_dump -U camara camara > "$ARQ"
echo "Backup salvo em $ARQ"
