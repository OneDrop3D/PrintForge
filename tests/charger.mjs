// Le moteur pour les essais sans navigateur : ui/moteur.js et ui/moteur.wasm (Rust), comme dans la page.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ui = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
export function chargerMoteur() {
  vm.runInThisContext(fs.readFileSync(path.join(ui, 'moteur.js'), 'utf8'), { filename: 'moteur.js' });
  globalThis.Moteur.charger(fs.readFileSync(path.join(ui, 'moteur.wasm')));
}
