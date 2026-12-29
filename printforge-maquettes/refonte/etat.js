// Maquette : langue, modèle et réglages communs à toutes les pages.
// Certains navigateurs (Firefox, Zen) gardent un stockage séparé pour chaque fichier ouvert : les choix suivent donc aussi dans l'adresse des liens.
window.Etat=(()=>{const CLES=['langue','modele','bobine','filtre','installe'],lu=q=>{const o={};for(const k of CLES){const v=q(k);if(v)o[k]=v}return [o,+q('maj')||0]};
const u=new URLSearchParams(location.search);let [url,tu]=lu(k=>u.get(k)),local={},tl=0;try{[local,tl]=lu(k=>localStorage[k])}catch(e){}
let maj=Math.max(tu,tl);const e=u.has('maj')?(tl>tu?local:url):{...local,...url};
const garder=()=>{try{for(const k of CLES)e[k]?localStorage[k]=e[k]:localStorage.removeItem(k);if(maj)localStorage.maj=maj}catch(x){}};
const lien=h=>{if(!Object.keys(e).length)return h;const w=new URL(h,location.href);for(const k of CLES)e[k]?w.searchParams.set(k,e[k]):w.searchParams.delete(k);w.searchParams.set('maj',maj||1);return w.href};
if(u.has('maj'))garder();
const suivre=x=>{const a=x.target.closest?.('a[href]');if(a&&a.protocol===location.protocol&&/\.html$/.test(a.pathname))a.href=lien(a.href)};
for(const t of['pointerdown','click','auxclick'])document.addEventListener(t,suivre,true);
return {get:k=>e[k],lien,set(k,v){v?e[k]=v:delete e[k];maj=Date.now();garder();try{history.replaceState(null,'',lien(location.href))}catch(x){}}}})();
