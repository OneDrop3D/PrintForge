import json,os,sys
d='trad/'
# termes relus à la main (sens selon l'écran)
F={'en':{'Annuler':'Undo','À venir':'Upcoming','Plateau':'Bed','Activez Atelier › MMU › Réglages › « Préparer la mise à jour USB du MMU », puis reliez le port micro-USB à l’ordinateur.':'Turn on Workshop › MMU › Settings › “Prepare MMU USB update”, then connect the micro-USB port to the computer.'},
'de':{'Annuler':'Rückgängig','À venir':'Als Nächstes'},'es':{'Annuler':'Deshacer','À venir':'Próximos'},'it':{'Annuler':'Annulla','À venir':'Prossimi'},'pl':{'Annuler':'Cofnij','À venir':'Nadchodzące'},'cs':{'Annuler':'Zpět','À venir':'Nadcházející'}}
fr=json.load(open(d+'fr.json'));T={}
for l in 'en cs de es it pl'.split():
    if os.path.exists(d+l+'.json'):
        t=json.load(open(d+l+'.json'))
        if len(t)==len(fr): T[l]={**dict(zip(fr,t)),**F[l]}
        else: print(l,'incomplet')
open(sys.argv[1]+'/textes.js','w').write('window.TOUS='+json.dumps(T,ensure_ascii=False,separators=(',',':'))+';\n');print(*T)
