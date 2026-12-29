// Captures et contrôle : node captures.mjs [dossier]
import {createRequire} from 'node:module';import fs from 'node:fs';
const b=process.env.HOME+'/Library/Application Support/fr.onedrop3d.gestion/banc-maquette';process.env.PLAYWRIGHT_BROWSERS_PATH=b+'/navigateurs';
const {webkit}=createRequire(b+'/')('playwright');const n=await webkit.launch();const ici=new URL('.',import.meta.url);
const F=fs.readdirSync(ici).filter(f=>f.endsWith('.html'));
await Promise.all([['',{viewport:{width:1280,height:800}}],['sombre-',{viewport:{width:1280,height:800},colorScheme:'dark'}],['tel-',{viewport:{width:390,height:800}}]].map(async([nom,opt])=>{const p=await(await n.newContext(opt)).newPage();p.on('pageerror',e=>console.log('ERREUR',p.url(),e.message));
for(const f of F){await p.goto(new URL(f,ici).href);const vides=await p.evaluate(async()=>(await Promise.all([...document.images].map(i=>i.decode().then(()=>0,()=>i.src)))).filter(Boolean));if(vides.length)console.log(f,'image absente',vides);const r=await p.evaluate(()=>({large:document.documentElement.scrollWidth-innerWidth,morts:[...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href')).filter(h=>!h.startsWith('http'))}));if(r.large>0)console.log(nom+f,'déborde de',r.large);for(const h of r.morts)if(!fs.existsSync(new URL(h.split('?')[0],ici)))console.log(f,'lien mort',h);
if(!nom||['accueil.html','stylo.html','guide-axes.html','ecran-imprimante.html'].includes(f))await p.screenshot({path:new URL('captures/'+nom+f.replace('html','png'),ici).pathname,fullPage:true});}}));
await n.close();
