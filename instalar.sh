#!/data/data/com.termux/files/usr/bin/bash
# Preparación de UNA sola vez en Termux. Después alcanza con tocar el ícono de Truquito
# (o ni eso: arranca solo al prender el celu).
# Uso:  bash instalar.sh
DIR="$(cd "$(dirname "$0")" && pwd)"

echo "1/4 Instalando lo necesario (nodejs, curl, cloudflared)…"
pkg update -y >/dev/null 2>&1
pkg install -y nodejs curl >/dev/null 2>&1
pkg install -y cloudflared >/dev/null 2>&1 || echo "   (cloudflared no se pudo instalar: andan igual los de la misma wifi)"

echo "2/4 Creando el acceso directo de un toque (Termux:Widget)…"
mkdir -p "$HOME/.shortcuts/tasks"
cat > "$HOME/.shortcuts/Truquito.sh" <<EOT
#!/data/data/com.termux/files/usr/bin/bash
cd "$DIR" && bash run.sh
EOT
cp "$HOME/.shortcuts/Truquito.sh" "$HOME/.shortcuts/tasks/Truquito-silencioso.sh"
cat > "$HOME/.shortcuts/Truquito-apagar.sh" <<EOT
#!/data/data/com.termux/files/usr/bin/bash
cd "$DIR" && bash stop.sh
EOT
chmod +x "$HOME/.shortcuts/"*.sh "$HOME/.shortcuts/tasks/"*.sh

echo "3/4 Dejando que el servidor arranque solo al prender el celu (Termux:Boot)…"
mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/truquito.sh" <<EOT
#!/data/data/com.termux/files/usr/bin/bash
termux-wake-lock
cd "$DIR" && TRUQUITO_NO_OPEN=1 bash run.sh
EOT
chmod +x "$HOME/.termux/boot/truquito.sh"

echo "4/4 Listo. Falta lo que solo puede hacer Android (se hace una vez):"
cat <<'EOT'

  A) Instalá desde F-Droid (de donde bajaste Termux, no de Play Store):
       • Termux:Widget  → el ícono de un toque
       • Termux:Boot    → que arranque solo al prender el celu (abrilo una vez)
  B) Mantené apretado el escritorio → Widgets → "Termux:Widget" → elegí "Truquito".
     Un toque y arranca todo y se abre el navegador.
  C) Ajustes de Android → Batería → Termux → "Sin restricciones" (para que no lo apague).
  D) En Chrome abrí http://localhost:3000 → menú ⋮ → "Instalar app" (o "Añadir a pantalla
     de inicio"): queda el ícono de Truquito que se abre a pantalla completa.

EOT
echo "Probalo ahora:  bash run.sh"
