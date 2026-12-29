import sys,time
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString, TCollection_AsciiString
from OCP.XCAFDoc import XCAFDoc_DocumentTool
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.RWGltf import RWGltf_CafWriter
from OCP.Message import Message_ProgressRange
from OCP.collections import Sequence_TDF_Label as Seq
t=time.time();d=TDocStd_Document(TCollection_ExtendedString("d"));r=STEPCAFControl_Reader();r.SetNameMode(True);r.SetColorMode(True)
r.ReadFile(sys.argv[1]);r.Transfer(d);print('lu',time.time()-t,flush=True)
st=XCAFDoc_DocumentTool.ShapeTool_s(d.Main());s=Seq();st.GetFreeShapes(s)
for i in range(1,s.Length()+1): BRepMesh_IncrementalMesh(st.GetShape_s(s.Value(i)),0.25,False,0.35,True)
print('maillé',time.time()-t,flush=True)
import inspect
w=RWGltf_CafWriter(TCollection_AsciiString(sys.argv[2]),True)
try:
    from OCP.collections import IndexedDataMap_TCollection_AsciiString_TCollection_AsciiString as M; m=M()
except Exception as e:
    import OCP.collections as C; print([x for x in dir(C) if 'Ascii' in x]); raise
print(w.Perform(d,m,Message_ProgressRange()),time.time()-t)
