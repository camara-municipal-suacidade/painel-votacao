#!/usr/bin/env bash
# Instalador do Plenário digital para Linux (Ubuntu/Debian).
# Uso: sudo bash instalacao/instalar-linux.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "$(id -u)" -ne 0 ]; then echo "Rode com sudo: sudo bash instalacao/instalar-linux.sh"; exit 1; fi

echo "==> Verificando o Docker..."
if ! command -v docker >/dev/null 2>&1; then
  echo "==> Instalando o Docker (precisa de internet)..."
  apt-get update -y
  apt-get install -y ca-certificates curl
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker >/dev/null 2>&1 || true

if [ ! -f .env ]; then
  echo "==> Gerando senhas do sistema..."
  gen() { tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }
  ADMIN_SENHA="$(gen 12)"
  cat > .env <<CONF
DB_SENHA=$(gen 24)
JWT_SECRET=$(gen 48)
ADMIN_LOGIN=admin
ADMIN_SENHA=${ADMIN_SENHA}
PORTA=80
COOKIE_SECURE=false
TRUST_PROXY=false
CONF
  chmod 600 .env
  NOVO=1
fi

echo "==> Montando e iniciando o sistema (a primeira vez leva alguns minutos)..."
docker compose up -d --build

IP="$(hostname -I | awk '{print $1}')"
PORTA="$(grep '^PORTA=' .env | cut -d= -f2)"
URL="http://${IP}"; [ "$PORTA" != "80" ] && URL="${URL}:${PORTA}"
echo
echo "============================================================"
echo " Plenário digital instalado!"
echo " Endereço para tablets e telão:  ${URL}"
echo " Telão:                          ${URL}/painel"
if [ "${NOVO:-0}" = 1 ]; then
echo " Login do administrador:         admin"
echo " Senha do administrador:         $(grep '^ADMIN_SENHA=' .env | cut -d= -f2)"
echo " ANOTE ESTA SENHA. Ela será trocada no primeiro acesso."
fi
echo " O sistema volta sozinho quando a máquina for ligada."
echo "============================================================"
