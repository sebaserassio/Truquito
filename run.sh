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
rm -f .tunnel.url
: > tunnel.log

# Cada proveedor: arranca el túnel y devuelve (en $URL) el link público, o vacío si no anduvo.
espera_url() {  # $1 = regex del link, $2 = segundos
  for i in $(seq 1 "$2"); do
    URL=$(grep -oE "$1" tunnel.log | head -1)
    [ -n "$URL" ] && return 0
    sleep 1
  done
  return 1
}
cortar_tunel() { [ -f .tunnel.pid ] && kill "$(cat .tunnel.pid)" 2>/dev/null; rm -f .tunnel.pid; }

echo "Creando link de internet..."
if command -v cloudflared >/dev/null 2>&1; then
  echo "  probando cloudflared..."
  # http2: el protocolo por defecto (QUIC/UDP) suele estar bloqueado en redes de celular y wifis
  nohup cloudflared tunnel --url "http://localhost:$PORT" --protocol http2 --no-autoupdate >> tunnel.log 2>&1 &
  echo $! > .tunnel.pid
  espera_url 'https://[a-z0-9-]+\.trycloudflare\.com' 30 || cortar_tunel
else
  echo "  (cloudflared no está instalado: pkg install cloudflared)"
fi
if [ -z "$URL" ] && command -v ssh >/dev/null 2>&1; then
  echo "  probando localhost.run (por ssh)..."
  nohup ssh -T -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes \
    -R "80:localhost:$PORT" nokey@localhost.run >> tunnel.log 2>&1 &
  echo $! > .tunnel.pid
  espera_url 'https://[a-z0-9]+\.lhr\.life' 25 || cortar_tunel
fi
if [ -z "$URL" ] && command -v ssh >/dev/null 2>&1; then
  echo "  probando pinggy (por ssh)..."
  nohup ssh -T -p 443 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes \
    -R "0:localhost:$PORT" a.pinggy.io >> tunnel.log 2>&1 &
  echo $! > .tunnel.pid
  espera_url 'https://[a-z0-9.-]+\.pinggy[a-z-]*\.(link|net|online)' 25 || cortar_tunel
fi
[ -n "$URL" ] && echo "$URL" > .tunnel.url
if [ -z "$URL" ] && ! command -v cloudflared >/dev/null 2>&1 && ! command -v ssh >/dev/null 2>&1; then
  echo "  Falta un túnel: pkg install cloudflared openssh"
fi

echo "=============================="
echo " TRUQUITO LISTO"
echo "=============================="
echo " Vos (este celu):   http://localhost:$PORT"
[ -n "$URL" ] && echo " Amigos (internet): $URL" || echo " (sin link de internet; andan los de la misma wifi). Mirá: tail tunnel.log"
grep "Amigos" server.log
echo "------------------------------"
echo " Para invitar: botón 📲 Invitar amigos (QR y WhatsApp)."
echo " Se apaga solo tras 30 min sin que nadie juegue (IDLE_MIN=N para cambiarlo)."
echo " Para apagar ya:  bash stop.sh  (o ⚙️ Panel admin → Terminar la juntada)"
echo "=============================="

if [ -z "$TRUQUITO_NO_OPEN" ] && command -v termux-open-url >/dev/null 2>&1; then
  termux-open-url "http://localhost:$PORT"
fi
