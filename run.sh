#!/usr/bin/env bash
# Levanta Truquito (servidor + link de internet) en segundo plano y abre el navegador.
# Uso: bash run.sh        (TRUQUITO_NO_OPEN=1 para que no abra el navegador)
cd "$(dirname "$0")" || exit 1
PORT="${PORT:-3000}"
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock   # que Android no duerma el servidor
bash stop.sh quiet
# si el puerto sigue ocupado (un servidor viejo arrancado a mano), lo cierra
if curl -s -o /dev/null "http://localhost:$PORT/" 2>/dev/null; then bash stop.sh quiet force; sleep 1; fi

nohup node server.js > server.log 2>&1 &
echo $! > .server.pid
for i in $(seq 1 40); do
  curl -s -o /dev/null "http://localhost:$PORT/" 2>/dev/null && break
  sleep 0.25
done

URL=""
if command -v cloudflared >/dev/null 2>&1; then
  : > tunnel.log
  nohup cloudflared tunnel --url "http://localhost:$PORT" --no-autoupdate > tunnel.log 2>&1 &
  echo $! > .tunnel.pid
  echo "Creando link de internet..."
  for i in $(seq 1 40); do
    URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' tunnel.log | head -1)
    [ -n "$URL" ] && break
    sleep 1
  done
fi

echo "=============================="
echo " TRUQUITO LISTO"
echo "=============================="
echo " Vos (este celu):   http://localhost:$PORT"
[ -n "$URL" ] && echo " Amigos (internet): $URL" || echo " (sin link de internet; andan los de la misma wifi)"
grep "Amigos" server.log
echo "------------------------------"
echo " Para invitar: botón 📲 Invitar amigos (QR y WhatsApp)."
echo " Se apaga solo tras 30 min sin que nadie juegue (IDLE_MIN=N para cambiarlo)."
echo " Para apagar ya:  bash stop.sh  (o ⚙️ Panel admin → Terminar la juntada)"
echo "=============================="

if [ -z "$TRUQUITO_NO_OPEN" ] && command -v termux-open-url >/dev/null 2>&1; then
  termux-open-url "http://localhost:$PORT"
fi
