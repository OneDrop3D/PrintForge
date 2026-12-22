//! JSON.parse : les projets, et les tables du moteur (src/donnees/*.json : réglages et leurs textes, polices, icônes).
use crate::valeur::{Cle, Val};
use std::collections::HashMap;

/// JSON.parse(texte) ; None s'il est mal formé.
pub fn lire(t: &str) -> Option<Val> {
    let mut l = Lecteur { o: t.as_bytes(), t, i: 0 };
    let v = l.valeur(0)?;
    l.blanc();
    (l.i == l.o.len()).then_some(v)
}
/// Une table du moteur, écrite dans ses sources.
pub fn donnees(t: &'static str) -> Val {
    lire(t).expect("donnée du moteur")
}

struct Lecteur<'a> { o: &'a [u8], t: &'a str, i: usize }
impl Lecteur<'_> {
    fn blanc(&mut self) {
        while matches!(self.o.get(self.i), Some(b' ' | b'\t' | b'\n' | b'\r')) { self.i += 1; }
    }
    fn mot(&mut self, m: &str, v: Val) -> Option<Val> {
        self.t.get(self.i..)?.starts_with(m).then(|| { self.i += m.len(); v })
    }
    fn valeur(&mut self, prof: usize) -> Option<Val> {
        if prof > 500 { return None; }
        self.blanc();
        match *self.o.get(self.i)? {
            b'n' => self.mot("null", Val::Nul),
            b't' => self.mot("true", Val::Bool(true)),
            b'f' => self.mot("false", Val::Bool(false)),
            b'"' => self.texte().map(Val::Texte),
            b'[' => {
                self.i += 1;
                let mut l = Vec::new();
                self.blanc();
                if self.o.get(self.i) == Some(&b']') { self.i += 1; return Some(Val::Liste(l)); }
                loop {
                    l.push(self.valeur(prof + 1)?);
                    self.blanc();
                    self.i += 1;
                    match *self.o.get(self.i - 1)? { b',' => {} b']' => return Some(Val::Liste(l)), _ => return None }
                }
            }
            b'{' => {
                self.i += 1;
                let mut champs: Vec<(Cle, Val)> = Vec::new();
                let mut rangs: HashMap<String, usize> = HashMap::new(); // la place de chaque clé : la dernière valeur l'emporte
                self.blanc();
                if self.o.get(self.i) == Some(&b'}') { self.i += 1; return Some(Val::Objet(champs)); }
                loop {
                    self.blanc();
                    let k = self.texte()?;
                    self.blanc();
                    if *self.o.get(self.i)? != b':' { return None; }
                    self.i += 1;
                    let v = self.valeur(prof + 1)?;
                    match rangs.get(&*k) {
                        Some(&r) => champs[r].1 = v,
                        None => { rangs.insert(k.to_string(), champs.len()); champs.push((k.into(), v)); }
                    }
                    self.blanc();
                    self.i += 1;
                    match *self.o.get(self.i - 1)? { b',' => {} b'}' => return Some(Val::Objet(champs)), _ => return None }
                }
            }
            _ => self.nombre(),
        }
    }
    fn nombre(&mut self) -> Option<Val> {
        let d = self.i;
        let suite = |i: &mut usize, o: &[u8]| { let a = *i; while matches!(o.get(*i), Some(b'0'..=b'9')) { *i += 1; } *i > a };
        if self.o[self.i] == b'-' { self.i += 1; }
        let zero = self.o.get(self.i) == Some(&b'0');
        let a = self.i;
        if !suite(&mut self.i, self.o) || (zero && self.i > a + 1) { return None; }
        if self.o.get(self.i) == Some(&b'.') { self.i += 1; if !suite(&mut self.i, self.o) { return None; } }
        if matches!(self.o.get(self.i), Some(b'e' | b'E')) {
            self.i += 1;
            if matches!(self.o.get(self.i), Some(b'+' | b'-')) { self.i += 1; }
            if !suite(&mut self.i, self.o) { return None; }
        }
        self.t[d..self.i].parse().ok().map(Val::Num)
    }
    fn hexa(&mut self) -> Option<u32> {
        let v = u32::from_str_radix(self.t.get(self.i..self.i + 4)?, 16).ok()?;
        self.i += 4;
        Some(v)
    }
    fn texte(&mut self) -> Option<String> {
        if self.o.get(self.i) != Some(&b'"') { return None; }
        self.i += 1;
        let mut s = String::new();
        loop {
            let d = self.i;
            while !matches!(self.o.get(self.i)?, b'"' | b'\\' | 0..=0x1F) { self.i += 1; }
            s.push_str(&self.t[d..self.i]);
            self.i += 1;
            match self.o[self.i - 1] {
                b'"' => return Some(s),
                b'\\' => {
                    self.i += 1;
                    s.push(match *self.o.get(self.i - 1)? {
                        b'"' => '"', b'\\' => '\\', b'/' => '/', b'b' => '\u{8}', b'f' => '\u{c}', b'n' => '\n', b'r' => '\r', b't' => '\t',
                        b'u' => {
                            let a = self.hexa()?;
                            if (0xD800..0xDC00).contains(&a) && self.t.get(self.i..)?.starts_with("\\u") {
                                let i = self.i;
                                self.i += 2;
                                let b = self.hexa()?;
                                if (0xDC00..0xE000).contains(&b) { char::from_u32(0x10000 + ((a - 0xD800) << 10) + (b - 0xDC00))? } else { self.i = i; '\u{FFFD}' }
                            } else { char::from_u32(a).unwrap_or('\u{FFFD}') }
                        }
                        _ => return None,
                    });
                }
                _ => return None,
            }
        }
    }
}

#[cfg(test)]
mod essais {
    use super::lire;
    #[test]
    fn json() {
        let v = lire(r#" {"a":[1,-2.5e1,true,null],"é":"x\n\u00e9\ud83d\ude00","a2":{}} "#).unwrap();
        assert_eq!(v.champ("a").elements()[1].num(), Some(-25.0));
        assert_eq!(v.champ("é").texte(), Some("x\né😀"));
        for t in ["", "{", "[1,]", "01", "{\"a\":1,}", "1 2", "\"\n\"", "+1", "nul", ".5", "[1 2]"] { assert!(lire(t).is_none(), "{t}"); }
        assert!(lire(&"[".repeat(100_000)).is_none());
    }
}
