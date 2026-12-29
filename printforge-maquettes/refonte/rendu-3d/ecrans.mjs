// Écrans de la première installation : accueil d'origine (icônes GPL du firmware de Prusa, traductions .po) et programme de démarrage (textes exacts du bootloader 2.6.0)
import {createRequire} from 'node:module';import fs from 'node:fs';const b=process.env.HOME+'/Library/Application Support/fr.onedrop3d.gestion/banc-maquette';process.env.PLAYWRIGHT_BROWSERS_PATH=b+'/navigateurs';const {webkit}=createRequire(b+'/')('playwright');
const F=process.env.HOME+'/.cache/od3d-fw-22-12/base-socle/',OUT=process.argv[2];fs.mkdirSync(OUT,{recursive:true});
const po=l=>{if(l==='en')return {};const t=fs.readFileSync(`${F}src/lang/po/${l}/Prusa-Firmware-Buddy_${l}.po`,'utf8'),r={};for(const m of t.matchAll(/msgid "(.*)"\nmsgstr "(.*)"/g))r[m[1]]=m[2];return r};
const ic=n=>'data:image/png;base64,'+fs.readFileSync(`${F}src/gui/res/png/${n}_80x80.png`).toString('base64');
const css='*{margin:0;box-sizing:border-box}body{width:480px;height:320px;background:#000;color:#fff;font:18px Helvetica,Arial,"Hiragino Sans";position:relative;overflow:hidden}.a{position:absolute}';
const n=await webkit.launch(),p=await n.newPage({viewport:{width:480,height:320},deviceScaleFactor:2});
const L=['Print','Preheat','Filament','Control','Settings','Info'],I=['print','preheat','spool_white','calibrate','settings','info'];
const fic=fs.readdirSync(F+'src/gui/res/png').filter(x=>x.endsWith('_80x80.png'));I[2]=(fic.find(x=>/^(filament|spool)/.test(x))||'info_80x80.png').replace('_80x80.png','');
for(const l of ['fr','en','cs','de','es','it','ja','pl','uk']){const T=po(l);
await p.setContent(`<style>${css}</style><div class="a" style="left:14px;top:10px;font-weight:700">CORE One</div><div class="a" style="top:38px;left:0;right:0;border-top:1px solid #444"></div>${L.map((t,i)=>{const x=80+120*(i%3),y=50+118*(i/3|0);return `<img class="a" src="${ic(I[i])}" style="left:${x}px;top:${y}px"><div class="a" style="left:${x-20}px;width:120px;text-align:center;top:${y+85}px;font-size:16px">${T[t]||t}</div>`}).join('')}<div class="a" style="left:0;right:0;bottom:0;height:30px;border-top:1px solid #444;padding:6px 14px;font-size:14px;color:#bbb">24/0°C &nbsp;&nbsp; 22/0°C</div>`);
await p.screenshot({path:`${OUT}/${l}-prusa.png`})}
const bt=(t,x,on)=>`<div class="a" style="left:${x}px;top:246px;width:206px;height:50px;line-height:50px;text-align:center;font-weight:700;background:${on?'#fa6831':'#333'};color:${on?'#000':'#fff'}">${t}</div>`;
const boot=async(f,t,c)=>{await p.setContent(`<style>${css}</style><div class="a" style="left:24px;top:22px;font-size:26px;font-weight:700;color:${t[1]||'#fff'}">${t[0]}</div>${c}`);await p.screenshot({path:`${OUT}/${f}.png`})};
const tx=(s)=>`<div class="a" style="left:24px;top:76px;font-size:21px;line-height:31px">${s}</div>`;
await boot('boot-nouveau',['New firmware'],tx('Firmware 9.2.1<br>available.')+bt('FLASH',24,1)+bt('SKIP',250));
await boot('boot-alerte',['Warning!','#ff8a5c'],tx('Firmware signature verification<br>failed!')+bt('IGNORE',24,1)+bt('CANCEL',250));
await boot('boot-ecriture',['Flashing firmware...'],`<div class="a" style="left:24px;top:130px;width:432px;height:26px;border:2px solid #fff"><div style="width:42%;height:100%;background:#fa6831"></div></div><div class="a" style="left:0;right:0;top:172px;text-align:center;font-size:24px">42%</div>`);
await n.close();
