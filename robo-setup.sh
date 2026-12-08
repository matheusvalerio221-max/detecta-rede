#!/usr/bin/env bash
# Liga o "Não sou um robô" (Cloudflare Turnstile) no login do Detecta Rede.
# Uso: sudo bash /opt/detecta-rede/robo-setup.sh
set -euo pipefail
cd /opt/detecta-rede
touch .env; chmod 600 .env
read -r -p "Cole a Site Key (chave do site, começa com 0x) e aperte Enter: " SITE; SITE="$(echo "$SITE" | tr -d '[:space:]')"
read -r -s -p "Cole a Secret Key (chave secreta) e aperte Enter: " SEC; echo; SEC="$(echo "$SEC" | tr -d '[:space:]')"
case "$SITE" in 0x*) ;; *) echo "A Site Key precisa começar com 0x. Nada foi alterado."; exit 1;; esac
[ ${#SEC} -ge 20 ] || { echo "Secret Key curta demais. Nada foi alterado."; exit 1; }
sed -i '/^TURNSTILE_SITE_KEY=/d;/^TURNSTILE_SECRET=/d' .env
printf 'TURNSTILE_SITE_KEY=%s\nTURNSTILE_SECRET=%s\n' "$SITE" "$SEC" >> .env
docker compose up -d app
echo "Pronto: o login agora pede \"Não sou um robô\". Para desligar: apague as duas linhas TURNSTILE do .env e rode este comando: docker compose up -d app"
