import os,sys
SP=os.getcwd();B0=os.path.expanduser("~/.cache/od3d-fw-22-12/finitions-27-12/banc/");os.chdir(B0)
sys.dont_write_bytecode=True
exec(open("photo.py").read().split('if __name__=="__main__":')[0])
MV=0x200060f0
def pose(usb):
    f=lambda a,v:u.mem_write(MV+a,struct.pack("<f",v))
    f(0x44,22);f(0x444,24);f(0x44c,0);u.mem_write(MV+0x3de,bytes([usb]))
u.mem_write(sym["version::project_version_suffix_short"],b"\0");u.mem_write(sym["version::project_version"],b"9.2.0\0")
from PIL import Image
def sauve(n):
    png(SP+"/accueil/"+n);im=Image.open(SP+"/accueil/"+n).convert("RGB");im.putdata([(0,0,0) if max(c)<0x28 else c for c in im.getdata()]);im.save(SP+"/accueil/"+n)
tour("accueil",False);pose(0);ouvre("screen_home_data_t");tour("repos",False);sauve(L+"-prusa.png")
ferme();pose(1);ouvre("screen_home_data_t");tour("repos",False);tour("repos",False);sauve(L+"-prusa-usb.png")
