//! Les valeurs échangées avec la page (ui/moteur.js) : ce que JavaScript sait passer d'un fil à l'autre, écrit en binaire.
//! Une liste de nombres et une liste de points ont leur propre forme : un tracé de 200 000 points se copie d'un bloc.
use std::any::Any;
use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub type Pt = [f64; 2];
pub type Cle = Cow<'static, str>;

#[derive(Clone, Debug)]
pub enum Val {
    Indefini,
    Nul,
    Bool(bool),
    Num(f64),
    Texte(String),
    Liste(Vec<Val>),
    /// une liste de nombres
    Nombres(Vec<f64>),
    /// une liste de [x, y]
    Paires(Vec<Pt>),
    /// les champs dans l'ordre où ils ont été posés, comme en JavaScript
    Objet(Vec<(Cle, Val)>),
    /// une Map
    Carte(Vec<(Val, Val)>),
    Octets(Rc<Vec<u8>>),
    /// Uint8ClampedArray (les pixels d'une ImageData)
    Pixels(Rc<Vec<u8>>),
    F32(Rc<Vec<f32>>),
    F64(Rc<Vec<f64>>),
    I32(Rc<Vec<i32>>),
    U16(Rc<Vec<u16>>),
    U32(Rc<Vec<u32>>),
    I16(Rc<Vec<i16>>),
    /// un objet que la page a envoyé une fois et qu'elle désigne ensuite (une image, un modèle 3D, les traits du plateau)
    Garde(Rc<Garde>),
}

/// Un objet gardé, avec ce qui a déjà été calculé pour lui (les WeakMap de l'ancien moteur).
pub struct Garde {
    pub val: Val,
    memo: RefCell<HashMap<String, Rc<dyn Any>>>,
}
impl std::fmt::Debug for Garde {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Garde({:?})", self.val)
    }
}
impl Garde {
    pub fn new(val: Val) -> Self {
        Garde { val, memo: RefCell::new(HashMap::new()) }
    }
    /// Le résultat de `calcul` pour cette clé, fait une seule fois.
    pub fn memo<T: 'static>(&self, cle: &str, calcul: impl FnOnce() -> T) -> Rc<T> {
        if let Some(v) = self.memo.borrow().get(cle) {
            if let Ok(v) = v.clone().downcast::<T>() {
                return v;
            }
        }
        let v = Rc::new(calcul());
        self.memo.borrow_mut().insert(cle.to_string(), v.clone());
        v
    }
}

pub static INDEFINI: Val = Val::Indefini;
// SAFETY: la page et son fil ont chacun leur instance, à un seul fil ; `INDEFINI` ne contient aucun Rc.
unsafe impl Sync for Val {}

impl Val {
    /// La valeur elle-même, ou celle de l'objet gardé.
    pub fn nu(&self) -> &Val {
        match self {
            Val::Garde(g) => g.val.nu(),
            v => v,
        }
    }
    /// `v[k]` ; Indefini s'il n'y est pas.
    pub fn champ(&self, k: &str) -> &Val {
        match self.nu() {
            Val::Objet(o) => o.iter().find(|(c, _)| c == k).map_or(&INDEFINI, |(_, v)| v),
            Val::Carte(c) => c.iter().find(|(c, _)| matches!(c, Val::Texte(t) if t == k)).map_or(&INDEFINI, |(_, v)| v),
            _ => &INDEFINI,
        }
    }
    pub fn a(&self, k: &str) -> bool {
        matches!(self.nu(), Val::Objet(o) if o.iter().any(|(c, _)| c == k))
    }
    /// `v == null` (null ou undefined)
    pub fn absent(&self) -> bool {
        matches!(self.nu(), Val::Nul | Val::Indefini)
    }
    pub fn indefini(&self) -> bool {
        matches!(self.nu(), Val::Indefini)
    }
    /// `typeof v === 'number'`
    pub fn num(&self) -> Option<f64> {
        if let Val::Num(n) = self.nu() { Some(*n) } else { None }
    }
    /// `typeof v === 'string'`
    pub fn texte(&self) -> Option<&str> {
        if let Val::Texte(t) = self.nu() { Some(t) } else { None }
    }
    pub fn booleen(&self) -> Option<bool> {
        if let Val::Bool(b) = self.nu() { Some(*b) } else { None }
    }
    pub fn est_objet(&self) -> bool {
        matches!(self.nu(), Val::Objet(_) | Val::Carte(_))
    }
    /// `Array.isArray(v)`
    pub fn est_liste(&self) -> bool {
        matches!(self.nu(), Val::Liste(_) | Val::Nombres(_) | Val::Paires(_))
    }
    /// Les éléments d'une liste (vide si ce n'en est pas une).
    pub fn elements(&self) -> Cow<'_, [Val]> {
        match self.nu() {
            Val::Liste(l) => Cow::Borrowed(l),
            Val::Nombres(l) => Cow::Owned(l.iter().map(|n| Val::Num(*n)).collect()),
            Val::Paires(l) => Cow::Owned(l.iter().map(|p| Val::Nombres(p.to_vec())).collect()),
            _ => Cow::Borrowed(&[]),
        }
    }
    pub fn longueur(&self) -> usize {
        match self.nu() {
            Val::Liste(l) => l.len(),
            Val::Nombres(l) => l.len(),
            Val::Paires(l) => l.len(),
            _ => 0,
        }
    }
    /// Une liste de nombres (chaque élément par Number()).
    pub fn nombres(&self) -> Vec<f64> {
        match self.nu() {
            Val::Nombres(l) => l.clone(),
            Val::F64(l) => l.to_vec(),
            Val::F32(l) => l.iter().map(|v| f64::from(*v)).collect(),
            v => v.elements().iter().map(crate::js::nombre).collect(),
        }
    }
    /// Une liste de points [x, y].
    pub fn paires(&self) -> Vec<Pt> {
        match self.nu() {
            Val::Paires(l) => l.clone(),
            v => v.elements().iter().map(|p| { let n = p.nombres(); [n.first().copied().unwrap_or(f64::NAN), n.get(1).copied().unwrap_or(f64::NAN)] }).collect(),
        }
    }
    pub fn octets(&self) -> Option<&Rc<Vec<u8>>> {
        match self.nu() {
            Val::Octets(o) | Val::Pixels(o) => Some(o),
            _ => None,
        }
    }
    /// Les champs d'un objet (vide si ce n'en est pas un).
    pub fn champs(&self) -> &[(Cle, Val)] {
        if let Val::Objet(o) = self.nu() { o } else { &[] }
    }
    /// L'objet gardé derrière cette valeur, s'il y en a un (pour ses résultats déjà calculés).
    pub fn garde(&self) -> Option<&Rc<Garde>> {
        if let Val::Garde(g) = self { Some(g) } else { None }
    }
    /// `{ ...v, k: x }` : le champ remplacé à sa place, ou ajouté à la fin.
    pub fn avec(mut self, k: impl Into<Cle>, x: impl Into<Val>) -> Val {
        self.poser(k, x);
        self
    }
    pub fn poser(&mut self, k: impl Into<Cle>, x: impl Into<Val>) {
        let (k, x) = (k.into(), x.into());
        if let Val::Garde(g) = self {
            *self = g.val.clone();
        }
        if let Val::Objet(o) = self {
            match o.iter_mut().find(|(c, _)| *c == k) {
                Some((_, v)) => *v = x,
                None => o.push((k, x)),
            }
        }
    }
}

macro_rules! depuis {
    ($($t:ty => |$v:ident| $e:expr;)*) => { $(impl From<$t> for Val { fn from($v: $t) -> Val { $e } })* };
}
depuis! {
    f64 => |v| Val::Num(v);
    usize => |v| Val::Num(v as f64);
    i32 => |v| Val::Num(f64::from(v));
    u32 => |v| Val::Num(f64::from(v));
    bool => |v| Val::Bool(v);
    &str => |v| Val::Texte(v.to_string());
    String => |v| Val::Texte(v);
    Vec<Val> => |v| Val::Liste(v);
    Vec<Pt> => |v| Val::Paires(v);
    Vec<f64> => |v| Val::Nombres(v);
    Pt => |v| Val::Nombres(v.to_vec());
    [f64; 6] => |v| Val::Nombres(v.to_vec());
    &[Pt] => |v| Val::Paires(v.to_vec());
    Vec<u8> => |v| Val::Octets(Rc::new(v));
    Vec<f32> => |v| Val::F32(Rc::new(v));
    Vec<i32> => |v| Val::I32(Rc::new(v));
    Vec<u16> => |v| Val::U16(Rc::new(v));
    Vec<u32> => |v| Val::U32(Rc::new(v));
}
impl<T: Into<Val>> From<Option<T>> for Val {
    fn from(v: Option<T>) -> Val {
        v.map_or(Val::Nul, Into::into)
    }
}

/// `objet! { "w" => 3.0, "nom" => "x" }` ; `objet! { ..base, "w" => 3.0 }` pour `{ ...base, w: 3 }`.
#[macro_export]
macro_rules! objet {
    (.. $base:expr $(, $k:expr => $v:expr)* $(,)?) => {{ #[allow(unused_mut)] let mut o = $crate::valeur::Val::clone(&$base); $( o.poser($k, $v); )* o }};
    ($($k:expr => $v:expr),* $(,)?) => { $crate::valeur::Val::Objet(vec![$((::std::borrow::Cow::from($k), $crate::valeur::Val::from($v))),*]) };
}
/// `liste![a, b]` : une liste de valeurs de types divers.
#[macro_export]
macro_rules! liste {
    ($($v:expr),* $(,)?) => { $crate::valeur::Val::Liste(vec![$($crate::valeur::Val::from($v)),*]) };
}

/* ---------- Écriture binaire (la même que ui/moteur.js) ---------- */
const NOUVELLE: u16 = 0xFFFF;

#[derive(Default)]
pub struct Ecrivain {
    pub o: Vec<u8>,
    cles: HashMap<String, u16>,
}
impl Ecrivain {
    fn u32(&mut self, n: usize) {
        self.o.extend_from_slice(&(n as u32).to_le_bytes());
    }
    /// Les suites de nombres commencent sur un multiple de 8 : la page les copie d'un bloc.
    fn caler(&mut self) {
        while self.o.len() % 8 != 0 {
            self.o.push(0);
        }
    }
    fn texte(&mut self, t: &str) {
        self.u32(t.len());
        self.o.extend_from_slice(t.as_bytes());
    }
    fn cle(&mut self, k: &str) {
        if let Some(i) = self.cles.get(k) {
            self.o.extend_from_slice(&i.to_le_bytes());
            return;
        }
        self.o.extend_from_slice(&NOUVELLE.to_le_bytes());
        self.texte(k);
        if self.cles.len() < NOUVELLE as usize {
            self.cles.insert(k.to_string(), self.cles.len() as u16);
        }
    }
    fn suite<T: Copy, const N: usize>(&mut self, tag: u8, l: &[T], vers: impl Fn(T) -> [u8; N]) {
        self.o.push(tag);
        self.u32(l.len());
        self.caler();
        self.o.reserve(l.len() * N);
        for v in l {
            self.o.extend_from_slice(&vers(*v));
        }
    }
    pub fn val(&mut self, v: &Val) {
        match v {
            Val::Indefini => self.o.push(0),
            Val::Nul => self.o.push(1),
            Val::Bool(b) => self.o.push(if *b { 3 } else { 2 }),
            Val::Num(n) => {
                self.o.push(4);
                self.o.extend_from_slice(&n.to_le_bytes());
            }
            Val::Texte(t) => {
                self.o.push(5);
                self.texte(t);
            }
            Val::Liste(l) => {
                self.o.push(6);
                self.u32(l.len());
                l.iter().for_each(|x| self.val(x));
            }
            Val::Objet(o) => {
                self.o.push(7);
                self.u32(o.len());
                for (k, x) in o {
                    self.cle(k);
                    self.val(x);
                }
            }
            Val::Paires(l) => {
                self.o.push(8);
                self.u32(l.len());
                self.caler();
                self.o.reserve(l.len() * 16);
                for p in l {
                    self.o.extend_from_slice(&p[0].to_le_bytes());
                    self.o.extend_from_slice(&p[1].to_le_bytes());
                }
            }
            Val::Octets(l) | Val::Pixels(l) => {
                self.o.push(if matches!(v, Val::Octets(_)) { 9 } else { 17 });
                self.u32(l.len());
                self.caler();
                self.o.extend_from_slice(l);
            }
            Val::F32(l) => self.suite(10, l, f32::to_le_bytes),
            Val::F64(l) => self.suite(11, l, f64::to_le_bytes),
            Val::I32(l) => self.suite(12, l, i32::to_le_bytes),
            Val::Nombres(l) => self.suite(13, l, f64::to_le_bytes),
            Val::U16(l) => self.suite(18, l, u16::to_le_bytes),
            Val::U32(l) => self.suite(19, l, u32::to_le_bytes),
            Val::I16(l) => self.suite(20, l, i16::to_le_bytes),
            Val::Carte(c) => {
                self.o.push(15);
                self.u32(c.len());
                for (k, x) in c {
                    self.val(k);
                    self.val(x);
                }
            }
            Val::Garde(g) => self.val(&g.val),
        }
    }
}

thread_local! {
    static GARDES: RefCell<HashMap<u32, Rc<Garde>>> = RefCell::new(HashMap::new());
}
/// Un objet que le moteur garde de lui-même (un modèle lu), sous le numéro que la page lui a réservé.
pub fn adopter(id: u32) -> Rc<Garde> {
    let g = Rc::new(Garde::new(Val::Nul));
    GARDES.with(|t| t.borrow_mut().insert(id, g.clone()));
    g
}
/// La page n'a plus cet objet : sa copie et ses résultats partent.
pub fn oublier(id: u32) {
    GARDES.with(|g| g.borrow_mut().remove(&id));
}

pub struct Lecteur<'a> {
    o: &'a [u8],
    i: usize,
    cles: Vec<String>,
}
impl<'a> Lecteur<'a> {
    pub fn new(o: &'a [u8]) -> Self {
        Lecteur { o, i: 0, cles: Vec::new() }
    }
    fn prendre(&mut self, n: usize) -> &'a [u8] {
        let r = &self.o[self.i..self.i + n];
        self.i += n;
        r
    }
    fn u32(&mut self) -> usize {
        u32::from_le_bytes(self.prendre(4).try_into().unwrap()) as usize
    }
    fn texte(&mut self) -> String {
        let n = self.u32();
        String::from_utf8_lossy(self.prendre(n)).into_owned()
    }
    fn cle(&mut self) -> Cle {
        let i = u16::from_le_bytes(self.prendre(2).try_into().unwrap());
        if i != NOUVELLE {
            return Cow::Owned(self.cles[i as usize].clone());
        }
        let k = self.texte();
        if self.cles.len() < NOUVELLE as usize {
            self.cles.push(k.clone());
        }
        Cow::Owned(k)
    }
    fn suite<T, const N: usize>(&mut self, vers: impl Fn([u8; N]) -> T) -> Vec<T> {
        let n = self.u32();
        self.i = self.i.next_multiple_of(8);
        self.prendre(n * N).chunks_exact(N).map(|c| vers(c.try_into().unwrap())).collect()
    }
    pub fn val(&mut self) -> Val {
        match self.prendre(1)[0] {
            0 => Val::Indefini,
            1 => Val::Nul,
            2 => Val::Bool(false),
            3 => Val::Bool(true),
            4 => Val::Num(f64::from_le_bytes(self.prendre(8).try_into().unwrap())),
            5 => Val::Texte(self.texte()),
            6 => { let n = self.u32(); Val::Liste((0..n).map(|_| self.val()).collect()) }
            7 => { let n = self.u32(); Val::Objet((0..n).map(|_| { let k = self.cle(); (k, self.val()) }).collect()) }
            8 => {
                let n = self.u32();
                self.i = self.i.next_multiple_of(8);
                Val::Paires(self.prendre(n * 16).chunks_exact(16).map(|c| [f64::from_le_bytes(c[..8].try_into().unwrap()), f64::from_le_bytes(c[8..].try_into().unwrap())]).collect())
            }
            9 => Val::Octets(Rc::new(self.suite(|c: [u8; 1]| c[0]))),
            10 => Val::F32(Rc::new(self.suite(f32::from_le_bytes))),
            11 => Val::F64(Rc::new(self.suite(f64::from_le_bytes))),
            12 => Val::I32(Rc::new(self.suite(i32::from_le_bytes))),
            13 => Val::Nombres(self.suite(f64::from_le_bytes)),
            14 => { let id = self.u32() as u32; GARDES.with(|g| g.borrow().get(&id).map_or(Val::Indefini, |x| Val::Garde(x.clone()))) }
            15 => { let n = self.u32(); Val::Carte((0..n).map(|_| { let k = self.val(); (k, self.val()) }).collect()) }
            16 => {
                let id = self.u32() as u32;
                let g = Rc::new(Garde::new(self.val()));
                GARDES.with(|t| t.borrow_mut().insert(id, g.clone()));
                Val::Garde(g)
            }
            17 => Val::Pixels(Rc::new(self.suite(|c: [u8; 1]| c[0]))),
            18 => Val::U16(Rc::new(self.suite(u16::from_le_bytes))),
            19 => Val::U32(Rc::new(self.suite(u32::from_le_bytes))),
            20 => Val::I16(Rc::new(self.suite(i16::from_le_bytes))),
            t => panic!("valeur inconnue : {t}"),
        }
    }
}
