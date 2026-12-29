set -e
NODE_PATH=$PWD/outil3d/node_modules:$PWD/rendu/node_modules outil3d/node_modules/.bin/esbuild rendu/vue3d.src.js --bundle --minify --format=iife --target=es2020 --outfile=vue3d.js --log-level=warning
node modeles3d.mjs M
