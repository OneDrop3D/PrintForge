#!/bin/sh
# Ouvre la maquette PrintForge en Liquid Glass dans le navigateur.
# Un petit serveur tourne tant que cette fenêtre reste ouverte : la fermer l'arrête.
cd "$(dirname "$0")/dist" || exit 1
PORT=8765
IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
echo "Maquette sur ce Mac : http://localhost:$PORT/#bureau"
[ -n "$IP" ] && echo "Sur le téléphone (même Wi-Fi) : http://$IP:$PORT/#telephone   (pliant : #pliant, tablette : #tablette)"
( sleep 1; open "http://localhost:$PORT/#bureau" ) &
exec python3 -m http.server "$PORT"
