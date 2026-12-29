import sys,struct,os
from unicorn import *; from unicorn.arm_const import *
B=open(os.path.expanduser('~/.cache/od3d-fw-22-12/deps/bootloader-coreone-2.6.0/bootloader.bin'),'rb').read()
W,H=480,320
class M:
    def __init__(s):
        s.u=u=Uc(UC_ARCH_ARM,UC_MODE_THUMB|UC_MODE_MCLASS); u.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_M4)
        u.mem_map(0x08000000,0x200000);u.mem_write(0x08000000,B);u.mem_map(0x20000000,0x40000);u.mem_map(0x10000000,0x10000)
        u.mem_map(0x40000000,0x100000);u.mem_map(0xE0000000,0x100000)
        u.reg_write(UC_ARM_REG_C1_C0_2,0xf<<20);u.reg_write(UC_ARM_REG_FPEXC,0x40000000)
        s.px=bytearray(W*H*3);s.w=[0,W-1,0,H-1];s.i=0;s.att=0;s.max=1e9;s.cmds=set()
        for a,f in((0x800818c,s.cmd),(0x8004708,s.data),(0x80045d6,s.rien),(0x8005750,s.delai)): u.hook_add(UC_HOOK_CODE,lambda uc,ad,n,_,f=f:f(),begin=a,end=a)
        s.sel=None
        u.hook_add(UC_HOOK_MEM_UNMAPPED,lambda uc,t,a,n,v,_:print('mem?',hex(a),hex(uc.reg_read(UC_ARM_REG_PC))) and False)
    def R(s,n): return s.u.reg_read(UC_ARM_REG_R0+n)
    def ret(s): s.u.reg_write(UC_ARM_REG_PC,s.u.reg_read(UC_ARM_REG_LR)|1)
    def rien(s): s.ret()
    def delai(s):
        s.att+=1
        if s.sel is not None: s.u.mem_write(0x20001798+0x244,struct.pack('<I',s.sel))
        if s.att>=s.max: s.u.emu_stop()
        else: s.ret()
    def cmd(s):
        c=s.R(0)&255;s.cmds.add(c);p,n=s.R(1),s.R(2);d=bytes(s.u.mem_read(p,n)) if p and n else b''
        if c==0x2a:s.w[0:2]=struct.unpack('>HH',d)
        elif c==0x2b:s.w[2:4]=struct.unpack('>HH',d)
        elif c==0x2c:s.i=0; s.pix(d)
        s.ret()
    def data(s): s.pix(bytes(s.u.mem_read(s.R(0),s.R(1)&0xffff)));s.ret()
    def pix(s,d):
        x0,x1,y0,y1=s.w;w=x1-x0+1
        for k in range(0,len(d)-2,3):
            x=x0+s.i%w;y=y0+s.i//w;s.i+=1
            if x<W and y<H and y<=y1:o=(y*W+x)*3;s.px[o:o+3]=d[k:k+3]
    def va(s,pc,*r,stop=0x08000244,sp=0x2001f000,regs={}):
        for i,v in enumerate(r): s.u.reg_write(UC_ARM_REG_R0+i,v)
        for k,v in regs.items(): s.u.reg_write(k,v)
        s.u.reg_write(UC_ARM_REG_SP,sp);s.u.reg_write(UC_ARM_REG_LR,stop|1)
        s.u.emu_start(pc|1,stop,timeout=60000000);s.att=0
    def png(s,f,bgr=False):
        from PIL import Image
        im=Image.frombytes('RGB',(W,H),bytes(s.px))
        if bgr: im=Image.merge('RGB',im.split()[::-1])
        im.save(f)
def mem(m,a,b): m.u.mem_write(a,b);return a
if __name__=='__main__':
    from PIL import Image
    O=sys.argv[1]
    def sauve(m,f,logo=False):
        m.png(f,True);im=Image.open(f)
        if logo: im.paste((0,0,0),(95,120,385,163))
        im.resize((960,640),Image.NEAREST).save(f)
    m=M();m.max=25;v=mem(m,0x20030000,bytes([9,2,1])+struct.pack('<H',18358)+b'OD3D\0'+b'\0'*50);n=mem(m,0x20030100,b'COREON~1.BBF\0');m.va(0x8009064,v,1,n);sauve(m,O+'/boot-nouveau.png')
    for q,x in (('boot-alerte',b'316'),('boot-alerte-l',b'356')):
        m=M();m.max=5;m.sel=0;c=B.find(b'\0'+x+b'\0')+1+0x08000000
        m.va(0x800b95e,sp=0x2001e000,regs={UC_ARM_REG_R11:6,UC_ARM_REG_S16:c});sauve(m,O+'/'+q+'.png')
    m=M();m.va(0x8008ba8,0);m.va(0x80093f0,0x801d466,42);m.va(0x8008648,mem(m,0x20030000,b'\0'*8),118,100);sauve(m,O+'/boot-ecriture.png',True)
