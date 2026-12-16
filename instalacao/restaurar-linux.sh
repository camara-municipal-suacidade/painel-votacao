#!/usr/bin/env bash
# Restaura um backup. Uso: sudo bash instalacao/restaurar-linux.sh backups/ARQUIVO.sql
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f "${1:-}" ] || { echo "Informe o arquivo de backup. Ex.: sudo bash instalacao/restaurar-linux.sh backups/plenario-2026-12-16_10-00.sql"; exit 1; }
read -r -p "Isto APAGA os dados atuais e coloca os do backup. Digite SIM para continuar: " OK
[ "$OK" = "SIM" ] || exit 1
docker compose stop app
docker compose exec -T db psql -U camara -d camara -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
docker compose exec -T db psql -U camara -d camara < "$1"
docker compose start app
echo "Backup restaurado."
