export { imprimante } from './imprimante.js';
import { T } from './base.js';
/** Une image déjà chargée, prête à poser sur un objet. */
export const texture = (im) => { const t = new T.Texture(im); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t; };
export { visite } from './visite.js';
