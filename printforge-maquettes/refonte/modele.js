// Maquette : le modèle choisi change l'image de l'accueil et les passages [data-pour].
const NOMS={one:'CORE One',plus:'CORE One+',gen2:'CORE One+ Gen 2',l:'CORE One L',lplus:'CORE One L+'};
let modele='gen2';modele=Etat.get('modele')||modele;if(!NOMS[modele])modele='gen2';
function appliquer(){
  document.querySelectorAll('[data-pour]').forEach(e=>e.hidden=!e.dataset.pour.split(' ').includes(modele));
  document.querySelectorAll('[data-modele]').forEach(e=>e.textContent=NOMS[modele]);
  document.querySelectorAll('select[data-choix]').forEach(e=>{e.innerHTML=Object.entries(NOMS).map(([k,n])=>`<option value="${k}">${n}</option>`).join('');if('indx' in e.dataset)e.innerHTML+='<option value="x">CORE One INDX</option><option value="xl">CORE One L INDX</option>';e.value=modele;e.onchange=()=>{if(!NOMS[e.value])return;modele=e.value;Etat.set('modele',modele);appliquer();document.dispatchEvent(new Event('modele'))}});
}
window.modeleChoisi=()=>modele;appliquer();
