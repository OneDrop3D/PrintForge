; od3d-stylo 1
; genere_par = OneDrop PrintForge 0.1.14
; feuille = A5
; feuille_mm = 148.00 x 210.00
; orientation = portrait
; boite_mm = 40.00 60.00 100.00 120.00
; stylos = 2
; stylo_1 = Noir ; 000000 ; feutre_fin ; vitesse 50 ; levee 2.00 ; appui 0.10
; stylo_2 = Rouge ; E53935 ; bille ; vitesse 40 ; levee 2.00 ; appui 0.25
; longueur_mm = 325
; estimated printing time (normal mode) = 3m 5s
M862.3 P "COREONE"
M862.6 P"OD3D Stylo"
M2020 V1 W148.00 H210.00 X40.00 Y60.00 I100.00 J120.00 P2
M73 P0 R2
M2021 S1 P2 N"Noir" C"000000" X40.00 Y60.00
M204 P1500 T1500
M73 P0 R2
G0 X40.00 Y60.00 F9000
G1 Z99.90 F1200
G1 X100.00 Y60.00 F3000
G1 X100.00 Y120.00
G1 X40.00 Y120.00
G1 X40.00 Y60.00
G1 Z102.00 F1200
M73 P74 R1
M2021 S2 P2 N"Rouge" C"E53935" X40.00 Y60.00
M204 P1500 T1500
M73 P74 R1
G0 X40.00 Y60.00 F9000
G1 Z99.75 F1200
G1 X100.00 Y120.00 F2400
G1 Z102.00 F1200
M73 P100 R0
M2022
