// Langues du firmware. Le français est la source ; textes/<langue>.js donne {texte français : traduction}.
const LANGUES={en:'English',cs:'Čeština',de:'Deutsch',es:'Español',fr:'Français',it:'Italiano',pl:'Polski'};
let langue=Etat.get('langue')||(navigator.language||'fr').slice(0,2);if(!LANGUES[langue])langue='en';
(()=>{const T=(window.TOUS||{})[langue]||{},norme=s=>s.replace(/\s+/g,' ').trim(),NB=/\d+(?:[.,]\d+)*/g,mod={},faits=new Set(),INLINE=new Set(['B','STRONG','EM','A','BR','I']),ATTR=['placeholder','aria-label','alt','title'];
for(const [k,v] of Object.entries(T))if(NB.test(k)){NB.lastIndex=0;mod[k.replace(NB,'#')]=v.replace(NB,'#')}
const manque=window.MANQUE=new Set(),toutes=new Set();
const tr=s=>{const k=norme(s);if(!k||!/\p{L}{2}/u.test(k)||faits.has(k))return null;toutes.add(k);if(langue==='fr')return null;let v=T[k];if(v==null){const m=mod[k.replace(NB,'#')];if(m!=null){const n=k.match(NB)||[];let i=0;v=m.replace(/#/g,()=>n[i++]??'')}}if(v==null){manque.add(k);return null}faits.add(norme(v));return v};
const inline=e=>[...e.querySelectorAll('*')].every(c=>INLINE.has(c.tagName)&&!c.id&&!c.className&&!c.hasAttribute('data-modele'));
function va(e){if(e.nodeType===3){const p=e.parentElement;if(p&&!p.closest('script,style,[data-nt]')){const v=tr(e.data);if(v!=null)e.data=e.data.replace(/\S[\s\S]*\S|\S/,()=>v)}return}
 if(e.nodeType!==1||/^(SCRIPT|STYLE)$/.test(e.tagName)||e.hasAttribute('data-nt'))return;
 for(const a of ATTR)if(e.hasAttribute(a)){const v=tr(e.getAttribute(a));if(v!=null)e.setAttribute(a,v)}
 const texte=[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim());
 if(texte&&e.children.length&&inline(e)){const v=tr(e.innerHTML);if(v!=null)e.innerHTML=v;return}
 [...e.childNodes].forEach(va)}
document.documentElement.lang=langue;va(document.body);{const v=tr(document.title);if(v!=null)document.title=v}
document.querySelectorAll('[data-fw]').forEach(i=>i.src='img/fw/'+langue+'-'+i.dataset.fw+'.webp');
document.querySelectorAll('[data-nom]').forEach(a=>a.dataset.nom+=' '+a.textContent.toLowerCase());
document.querySelectorAll('select[data-langue]').forEach(s=>{s.innerHTML=Object.entries(LANGUES).map(([k,n])=>`<option value="${k}">${n}</option>`).join('');s.value=langue;s.onchange=()=>{Etat.set('langue',s.value);const u=Etat.lien(location.href);if(u===location.href)location.reload();else location.replace(u)}});
new MutationObserver(l=>{for(const m of l){if(m.type==='characterData')va(m.target);m.addedNodes.forEach(n=>n.isConnected&&va(n))}}).observe(document.body,{childList:true,subtree:true,characterData:true});
const caler=()=>document.querySelectorAll('.vue>b').forEach(b=>{b.style.marginLeft='';const v=b.parentElement.getBoundingClientRect(),q=b.getBoundingClientRect();if(!q.width)return;const d=Math.max(0,v.left+6-q.left)-Math.max(0,q.right-v.right+6);if(d)b.style.marginLeft=d+'px'});
caler();document.fonts.ready.then(caler);addEventListener('resize',caler);document.addEventListener('change',()=>setTimeout(caler));
window.cles=()=>[...toutes]})();
