#!/bin/sh
# Compile le moteur et le pose dans ui/moteur.wasm, avec l'empreinte de ses sources (moteur/empreinte.txt). Ces deux
# fichiers sont suivis par git : construire PrintForge (Publieur, CI, Android) ne demande donc rien de plus.
# tests/moteur.mjs vérifie que ui/moteur.wasm est bien celui de ces sources.
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.rustup/toolchains/stable-aarch64-apple-darwin/bin:$HOME/.cargo/bin:$PATH"
cargo build --release --target wasm32-unknown-unknown || exit 1
cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/moteur.wasm" ../ui/moteur.wasm
node ../tests/moteur.mjs --empreinte > empreinte.txt || exit 1
ls -l ../ui/moteur.wasm | awk '{print "ui/moteur.wasm : " $5 " octets"}'
