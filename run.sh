#!/usr/bin/env bash
# Arranca el server + túnel público. Uso: bash run.sh
cd "$(dirname "$0")"
termux-wake-lock 2>/dev/null
pkill -f "node server.js" 2>/dev/null; pkill cloudflared 2>/dev/null
node server.js > server.log 2>&1 &
sleep 1
URL=""
if command -v cloudflared >/dev/null 2>&1; then
  cloudflared tunnel --url http://localhost:3000 --no-autoupdate > tunnel.log 2>&1 &
  echo "Creando link de internet..."
  for i in $(seq 1 40); do
    URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' tunnel.log | head -1)
    [ -n "$URL" ] && break
    sleep 1
  done
fi
clear
echo "=============================="
echo " TRUQUITO LISTO"
echo "=============================="
echo " Vos (este celu):  http://localhost:3000"
[ -n "$URL" ] && echo " Amigos (internet): $URL" || echo " (no se pudo crear el link de internet; igual andan los de wifi)"
grep "Amigos" server.log
echo "------------------------------"
echo " Dejá esta pantalla abierta."
echo " Ctrl+C para cerrar todo."
echo "=============================="
trap 'pkill -f "node server.js"; pkill cloudflared; exit' INT TERM
wait
