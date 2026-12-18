import sys, capstone
from elftools.elf.elffile import ELFFile
f=ELFFile(open(sys.argv[1],'rb'))
syms={}
for s in f.get_section_by_name('.symtab').iter_symbols():
    if s['st_value'] and s.name: syms.setdefault(s['st_value'],s.name)
addr_of={v:k for k,v in syms.items()}
def read(addr,n):
    for sec in f.iter_sections():
        a=sec['sh_addr']; 
        if sec['sh_type']=='SHT_PROGBITS' and a<=addr<a+sec['sh_size']:
            d=sec.data(); o=addr-a; return d[o:o+n]
md=capstone.Cs(capstone.CS_ARCH_XTENSA, capstone.CS_MODE_XTENSA_ESP32S3 if hasattr(capstone,'CS_MODE_XTENSA_ESP32S3') else 0)
def dis(addr,n=200):
    for i in md.disasm(read(addr,n),addr):
        extra=''
        for t in i.op_str.replace(',',' ').split():
            try:
                v=int(t,16)
                if v in syms: extra=' <'+syms[v]+'>'
            except: pass
        print(hex(i.address), i.mnemonic, i.op_str, extra)
if __name__=='__main__':
    name=sys.argv[2]; n=int(sys.argv[3]) if len(sys.argv)>3 else 200
    a=addr_of.get(name) or int(name,16)
    dis(a,n)
