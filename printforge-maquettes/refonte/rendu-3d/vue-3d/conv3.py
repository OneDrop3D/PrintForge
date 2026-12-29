from PIL import Image
R='~/Desktop/Application/printforge/printforge-maquettes/refonte/img/'
for a,b,t in [(f'ph3/{k}-depart.png',f'machine-{k}.webp',(1000,1000)) for k in('one','plus','gen2','l','lplus')]+[('ph3/gen2-essuie.png','essuie.webp',(1000,625)),('ph3/lplus-essuie.png','l-essuie.webp',(1000,625)),('e-buse/buse.png','buse.webp',(1000,625))]:
    m=Image.open(a).convert('RGBA');print(a,m.size,m.getpixel((1,1)));m.resize(t,Image.LANCZOS).save(R+b,quality=88)
