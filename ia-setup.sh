#!/usr/bin/env bash
# Liga a Assistente IA: grava a chave do Groq e cria a chave interna do WhatsApp (Evolution) no .env, depois sobe os serviços.
# Uso: sudo bash /opt/detecta-rede/ia-setup.sh
set -euo pipefail
cd /opt/detecta-rede
touch .env; chmod 600 .env
if ! grep -q '^EVOLUTION_KEY=.' .env; then
  sed -i '/^EVOLUTION_KEY=/d' .env
  echo "EVOLUTION_KEY=$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 40)" >> .env
  echo "Chave interna do WhatsApp criada."
fi
read -r -s -p "Cole a chave do Groq (começa com gsk_) e aperte Enter: " KEY; echo
KEY="$(echo "$KEY" | tr -d '[:space:]')"
case "$KEY" in gsk_*) ;; *) echo "A chave precisa começar com gsk_. Nada foi alterado."; exit 1;; esac
sed -i '/^GROQ_API_KEY=/d' .env
echo "GROQ_API_KEY=$KEY" >> .env
echo "Chave do Groq gravada."
docker compose up -d --build --remove-orphans
echo "Assistente pronta. Abra o Detecta Rede > Assistente IA > Conectar WhatsApp."
