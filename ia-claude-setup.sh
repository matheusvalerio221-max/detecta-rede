#!/usr/bin/env bash
# Liga o Claude (Anthropic) como IA principal da assistente. O Groq continua como reserva e na transcrição.
# Uso: sudo bash /opt/detecta-rede/ia-claude-setup.sh
set -euo pipefail
cd /opt/detecta-rede
touch .env; chmod 600 .env
read -r -s -p "Cole a chave da Anthropic (começa com sk-ant-) e aperte Enter: " KEY; echo; KEY="$(echo "$KEY" | tr -d '[:space:]')"
case "$KEY" in sk-ant-*) ;; *) echo "A chave precisa começar com sk-ant-. Nada foi alterado."; exit 1;; esac
echo "Testando a chave..."
CODE=$(curl -s -o /tmp/claude-teste.json -w '%{http_code}' https://api.anthropic.com/v1/messages -H "x-api-key: $KEY" -H "anthropic-version: 2023-06-01" -H "content-type: application/json" \
  -d '{"model":"claude-haiku-5-5","max_tokens":10,"messages":[{"role":"user","content":"Responda só: ok"}]}' || true)
if [ "$CODE" != "200" ]; then echo "A Anthropic recusou a chave (código $CODE):"; head -c 400 /tmp/claude-teste.json; echo; rm -f /tmp/claude-teste.json; echo "Nada foi alterado."; exit 1; fi
rm -f /tmp/claude-teste.json
sed -i '/^ANTHROPIC_API_KEY=/d' .env
printf 'ANTHROPIC_API_KEY=%s\n' "$KEY" >> .env
docker compose up -d app
echo "Pronto: a assistente agora usa o Claude. Acompanhe o gasto em Assistente IA > Custos da IA."
