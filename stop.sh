#!/usr/bin/env bash
# Apaga Truquito: cierra el servidor y el túnel que arrancó run.sh (por PID).
# Uso: bash stop.sh          ("bash stop.sh quiet force" además busca por nombre procesos sueltos)
cd "$(dirname "$0")" || exit 1
for f in .server.pid .tunnel.pid; do
  [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null
  rm -f "$f"
done
if [ "$2" = "force" ] || [ "$1" = "force" ]; then
  pkill -f "node server.js" 2>/dev/null
  pkill cloudflared 2>/dev/null
fi
[ "$1" = "quiet" ] || echo "Truquito detenido."
exit 0
