"""Import: Rohtext -> sauberer Buchtext.

Python-Fassung von referenz/import/format.js, gleiche Regeln und gleiche Ergebnisse (tests/test_format.py vergleicht beide).
Zusätzlich merkt sich jeder Kapitelkopf, aus welcher Antwort er stammt, damit ältere Fassungen als Version gespeichert werden können.
"""
import re
import unicodedata

NUM = "[0-9]+|[ivxlc]+|eins|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf"
L = r"[^\W\d_]"  # ein Buchstabe, entspricht \p{L}
I = re.I
SW = re.compile(r"^##\s+(User|Assistant|Summary|System)\b\s*(?:·\s*(.+?)\s*)?(?:\(([^()]*)\))?\s*\Z")
ROLLE = re.compile(r"^(user|you|du|assistant|ai|ki|system|spicy|pyrite|indigo|eni|spicywriter|human)\s*:?\Z", I)
STEMPEL = re.compile(r"^[\[(]?\d{1,4}[-./]\d{1,2}[-./]\d{2,4}[,\s]+\d{1,2}:\d{2}")
VORREDE = re.compile(r"^(hier (ist|kommt|sind)|natürlich|gerne|klar|okay|absolut|sure|here('|’)?s|here is|of course|certainly)\b", I)
NACHFRAGE = re.compile(r"^(möchtest du|soll ich|willst du,? dass ich|wie willst du|sag mir|lass mich wissen|wenn du möchtest"
                       r"|would you like|let me know|want me to)\b", I)
KAPITEL = re.compile(r"^(kapitel|chapter|teil)\s+(" + NUM + r")(?![\wäöüß])\s*[:.–—-]*\s*(.*)\Z", I)
NEBEN = re.compile(r"^(prolog|epilog)\b\s*[:.–—-]*\s*(.*)\Z", I)
SZENE = re.compile(r"^([*_\-~#=·•⁂]\s*){3,}\Z|^\*\Z|^#\Z")
DENKEN = re.compile(r"think|denkprozess|gedankengang|schritt [a0-9]|step [a0-9]|memory-check|analyse:", I)
# Anweisung, etwas Vorhandenes zu ändern (nicht: weiterschreiben)
NEU = re.compile(
    rf"(?<!{L})(umschreib|umgeschrieben|umzuschreiben|umformulier|überarbeit|korrigier|verbesser|ersetz|änder|rewrite|rephrase|revise|redo){L}*"
    rf"|(?<!{L})(schreib|formulier|mach){L}*(?!{L}).{{0,80}}?(?<!{L})(neu|nochmal|noch ?mal|noch einmal|anders"
    rf"|um(?=\s*([.,;:!)]|\Z|(und|aber|so|dass)(?!{L}))))(?!{L})", I)
_OPT = r"(option|variante|möglichkeit|richtung|vorschlag|choice)\s+([a-h]|[1-9])(?![\wäöüß])"
OPTION = re.compile(rf"^\s*(?:[*+-]\s+)?[*_]*{_OPT}[*_]*\s*[:.)–-]", I)
WAHL = re.compile(_OPT, I)
NUMMER = re.compile(r"^\s*[*_]*([1-9])[.)]\s")  # nummerierte Vorschläge, nur gleich nach einer Frage
UEBERS = r"[?:][*_]*\Z|^#|^\*\*[^*]+\*\*\Z"
# Worte, mit denen die KI über die Geschichte spricht, und die Aufforderung am Ende
WERKSTATT = re.compile(r"protagonist|kapitel|szene|charakter|profil|geschichte|handlung|stichpunkt|prosa|plot|roman|genre|schreibstil|chapter|scene|story|character", I)
EINLADUNG = re.compile(r"\b(ich bin (ganz )?bereit|leg los|gib mir|sag mir|erzähl mir|ich warte|ready when|tell me|give me)\b|\?[*_\s]*\Z", I)
# „Das Kapitel müssen wir ändern“ meint das ganze letzte, „so lassen wir das nicht“ nur vielleicht
GANZES = re.compile(r"\b(das|dem|dieses|diesem|letzte|letztes|letzten|ganze) kapitel(?![\wäöüß])(?!\s*[0-9])", I)
SO_NICHT = re.compile(r"\bso lassen wir\b[^.!?]{0,60}\bnicht\b", I)
AUTOTITEL = re.compile(r"^Story [A-Z][a-z]{2} \d{1,2}\b")
FREMD = re.compile(
    "[\u3005\u3007\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\U00020000-\U0003134f"  # Han
    "\u3041-\u309f\u30a1-\u30ff\u31f0-\u31ff\uff66-\uff9d"                       # Hiragana, Katakana
    "\u1100-\u11ff\u3131-\u318e\ua960-\ua97c\uac00-\ud7fb"                       # Hangul
    "\u0400-\u052f\u1c80-\u1c88\u2de0-\u2dff\ua640-\ua69f"                       # Kyrillisch
    "\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufefc"          # Arabisch
    "\u0e01-\u0e5b\u0900-\u097f\ua8e0-\ua8ff]+")                                 # Thai, Devanagari

ANFUEHRUNG = {"»": "»«›‹", "„": "„“‚‘"}


def quotes(t: str, q: str = "»") -> str:
    a, b, c, d = ANFUEHRUNG[q]
    n = len(t)

    def vor(i):
        while i >= 0 and t[i] in "*_":
            i -= 1
        return " " if i < 0 else t[i]

    def nach(i):
        while i < n and t[i] in "*_":
            i += 1
        return t[i] if i < n else " "

    out, innen = [], False
    for i, ch in enumerate(t):
        if ch in '"„“”»«':
            # Öffnend nur, wenn davor Platz ist UND danach Text kommt: »Ich–« endet auch nach einem Strich.
            auf = re.match(r"[\s(\[–—‚›'‘]", vor(i - 1)) and not re.match(r"[\s.,;:!?)\]]", nach(i + 1))
            out.append(a if ch == "„" else b if ch == "”" else a if auf else b)
        elif ch in "'‚‘’›‹`´":
            if re.match(r'[\s(\[–—"„“”»«]', vor(i - 1)) and re.search(r"""['’‘‹]([\s.,;:!?…)"“”«»–]|\Z)""", t[i + 1:i + 4000]):
                out.append(c)
                innen = True
            elif innen and not re.match(r"[a-zäöüß]", t[i + 1:i + 2] or " ", I):
                out.append(d)
                innen = False
            else:
                out.append("’")
        else:
            out.append(ch)
    return "".join(out)


def parse_sw(raw: str):
    """Export in seine Teile zerlegen. None, wenn es kein SpicyWriter-Export ist."""
    kopf, teile, akt = [], [], None
    for z in re.sub(r"\r\n?", "\n", raw).split("\n"):
        m = SW.match(z)
        if not m or (not m[2] and m[3] is None):
            (akt["z"] if akt else kopf).append(z)
            continue
        wer, mw, klammer = m[1], m[2] or "", m[3] or ""
        i = mw.rfind(",")
        art = ("user" if wer == "User" else "summary" if wer == "Summary" else "system" if wer == "System"
               else "denken" if re.match(r"thinking\Z", klammer, I) else "antwort")
        akt = {"art": art, "modell": (mw[:i] if i > 0 else mw).strip(), "stil": mw[i + 1:].strip() if i > 0 else "",
               "zeit": klammer if re.search(r"\d", klammer) else "", "z": []}
        teile.append(akt)
    if not any(t["art"] == "antwort" for t in teile):
        return None
    k = "\n".join(kopf)

    def g(r):
        m = re.search(r, k, re.M)
        return m[1] if m else ""
    for t in teile:
        t["text"] = "\n".join(t.pop("z")).strip()
    return {"titel": re.sub(r"^[*_]+|[*_]+\Z", "", g(r"^#\s+(.+?)\s*$")).strip(), "erstellt": g(r"^\*Created:\s*(.+?)\*"),
            "geaendert": g(r"^\*Updated:\s*(.+?)\*"), "teile": teile}


def ohne_denken(t: str):
    """Denkprozess, den manche Persönlichkeiten als Zitatblock vor die Antwort schreiben."""
    m = re.match(r"\s*((?:>.*(?:\n|\Z))+)", t)
    return (t[m.end():].strip(), True) if m and DENKEN.search(m[1]) else (t, False)


def ist_gespraech(t: str) -> bool:
    """Antwort, in der die KI über das Schreiben spricht, statt zu erzählen."""
    z = t.split("\n")

    def n(r):
        return sum(1 for x in z if re.match(r, x))
    p = absaetze(t)
    if (not any(SZENE.match(x.strip()) or x.startswith("#") for x in z if x.strip()) and len(worte(t)) < 400
            and len({m.lower() for m in WERKSTATT.findall(t)}) >= 3 and p and EINLADUNG.search(p[-1]) and not re.match(r'[„"»“]', p[-1])):
        return True
    kopf = sum(1 for x in z if re.match(r"#{1,6}\s", x) and not KAPITEL.match(re.sub(r"^#+\s*|[*_]", "", x)))
    return (n(r"\s*>?\s*(\d+\.|[*+-])\s+\S") >= 3 or kopf >= 2 or n(r">") >= 3
            or (len(re.split(r"\s+", t)) < 120 and bool(VORREDE.match(t)) and bool(re.search(r"\?\s*\Z", t))))


# --- Kommentar vor und Vorschläge nach der eigentlichen Geschichte

def schluss(t: str):
    """„Wie soll es weitergehen?“ mit Option A und B am Ende abtrennen: (Text, Vorschläge, {Kennung: Vorschlag})."""
    z = t.split("\n")
    opt = [(i, m[2].upper()) for i, x in enumerate(z) if (m := OPTION.match(x))]
    if not opt:
        opt = [(i, m[1]) for i, x in enumerate(z) if (m := NUMMER.match(x))]
        liste = True
    else:
        liste = False
    erste = max((i for i, k in opt if k in "A1"), default=None)
    opt = [(i, k) for i, k in opt if erste is not None and i >= erste]
    voll = [i for i, x in enumerate(z) if x.strip()]
    if len(opt) < 2 or sum(i > opt[-1][0] for i in voll) > 2:
        return t, "", {}
    vor = [i for i in voll if i < erste]
    if not vor:
        return t, "", {}
    p, von = z[vor[-1]].strip(), erste
    if liste and not (len(vor) > 1 and SZENE.match(z[vor[-2]].strip()) and re.search(r"\?[*_]*\Z", p)):
        return t, "", {}  # eine Liste allein kann auch zur Geschichte gehören: Trennlinie und Frage müssen davor stehen
    if not SZENE.match(p):  # davor muss eine Frage oder Überschrift stehen, sonst gehört es zur Geschichte
        if len(p) > 200 or not re.search(UEBERS, p):
            return t, "", {}
        von = vor.pop()
    while vor and SZENE.match(z[vor[-1]].strip()):
        vor.pop()
    if not vor:
        return t, "", {}
    texte = {k: re.sub(r"[*_]+", "", re.sub(r"^\s*[*+-]\s+", "", z[i])).strip() for i, k in opt}
    return "\n".join(z[:vor[-1] + 1]), "\n".join(z[von:]).strip(), texte


def vorspann(t: str):
    """Kurzer Text vor der ersten Trennlinie: (Vorspann, Rest). Ob es ein Kommentar ist, zeigt erst der Vergleich aller Antworten."""
    z = t.split("\n")
    i = next((i for i, x in enumerate(z) if SZENE.match(x.strip())), None)
    if i is None:
        return "", t
    k, rest = "\n".join(z[:i]).strip(), "\n".join(z[i + 1:]).strip()
    n = len(worte(k))
    kopf = any(re.match(r"\s*#", x) or KAPITEL.match(b := re.sub(r"[*_]", "", x).strip()) or NEBEN.match(b) for x in z[:i])
    return (k, rest) if 12 <= n <= 150 and len(absaetze(k)) <= 3 and not kopf and len(worte(rest)) > n else ("", t)


def mit_wahl(frage: str, opt: dict) -> str:
    """Zu „Option B“ gehört der Text dieser Option, sonst sagt die Anweisung später nichts mehr."""
    k = {m[2].upper() for m in WAHL.finditer(frage)} or {m[1].upper() for m in [re.match(r"\W*([a-h1-9])\W*\Z", frage, I)] if m}
    return f"{frage}\n\n{opt[x]}" if len(k) == 1 and (x := min(k)) in opt else frage


# --- Umgeschriebene Antworten finden: Wie viel der neuen Antwort steht schon in einer früheren?

def worte(t: str) -> list[str]:
    return re.findall(r"[^\W_]+", t.lower())


def absaetze(t: str) -> list[str]:
    return [p for p in (x.strip() for x in re.split(r"\n[ \t]*\n+", t)) if p]


def kopfzeilen(t: str) -> list[str]:
    return [x for x in t.split("\n") if re.match(r"\s*(#|\*\*)", x) and len(x) < 100 and KAPITEL.match(re.sub(r"[*_#]", "", x).strip())]


def eigene_koepfe(t: str) -> list[str]:
    """Kapitelüberschriften im Text, vergleichbar gemacht. Gleiche Nummer und gleicher Titel heißt: dasselbe Kapitel noch einmal."""
    return [" ".join(worte(x)) for x in kopfzeilen(t)]


class Vergleich:
    """Merkt sich die Wortgruppen je Text. Ohne das wird ein langer Export quadratisch teuer."""

    def __init__(self):
        self._g = {}

    def gruppen(self, t):
        if t not in self._g:
            w = worte(t)
            self._g[t] = ({" ".join(w[i:i + 4]) for i in range(len(w) - 3)}, len(w))
        return self._g[t]

    def deckung(self, neu, alt):
        a, b = self.gruppen(neu)[0], self.gruppen(alt)[0]
        return len(a & b) / len(a) if a else 0

    def pruefe(self, text, frage, kap):
        if not kap:
            return None
        wunsch, d, z = bool(NEU.search(frage)), 0, len(kap) - 1
        lang = self.gruppen(text)[1] >= .6 * self.gruppen(kap[z]["text"])[1]
        eigen = eigene_koepfe(text)
        if lang and ((eigen and eigen[0] in eigene_koepfe(kap[z]["text"])) or (wunsch and GANZES.search(frage) and not re.search(r"kapitel\s+[0-9]", frage, I))):
            return {"ziel": z, "art": "ersetzt", "von": None}
        wunsch = wunsch or bool(SO_NICHT.search(frage))
        for i, k in enumerate(kap):
            x = self.deckung(text, k["text"])
            if x >= d and x > .04:
                d, z = x, i
        if d < .25 and not (wunsch and d >= .08):
            return {"ziel": z, "art": "unklar", "von": None} if wunsch else None
        if self.gruppen(text)[1] >= .6 * self.gruppen(kap[z]["text"])[1]:
            return {"ziel": z, "art": "ersetzt", "von": None}
        s = stelle(text, kap[z]["text"])
        return {"ziel": z, "art": "stelle" if s else "unklar", "von": s}


def stelle(neu: str, alt: str):
    """Welche Absätze der alten Fassung entsprechen einer kurzen neuen Passage? (von, bis) oder None."""
    A = [set(worte(p)) for p in absaetze(alt)]
    N = [set(worte(p)) for p in absaetze(neu) if not p.endswith(":")]
    t = []
    for x in N:
        b, bi = 0, -1
        for i, y in enumerate(A):
            d = 2 * len(x & y) / (len(x) + len(y) or 1)
            if d > b:
                b, bi = d, i
        if b >= .45:
            t.append(bi)
    if not t:
        return None
    v, z = min(t), max(t)
    return (v, z) if z - v + 1 <= len(N) * 2 + 2 else None


class _Setzer:
    """Setzt Text in Blöcke: h = Kapitelkopf (n Nummer, s Titel, quelle), p = Absatz, b = Szenenwechsel."""

    def __init__(self, q, keep):
        self.q, self.keep = q, keep
        self.n = dict.fromkeys("kqdesbut", 0)
        self.gone, self.warn, self.blocks, self.title, self.quelle = [], [], [], "", None

    def drop(self, p, wofuer, id=None):
        id = p if id is None else id
        if id in self.keep:
            return False
        self.gone.append({"id": id, "w": wofuer, "p": p[:170].strip() + " …" if len(p) > 170 else p})
        return True

    def letzter(self, art):
        return bool(self.blocks) and self.blocks[-1]["t"] == art

    def szene(self):
        if self.letzter("p"):
            self.blocks.append({"t": "b"})

    def kopf(self, n, s, auto=False):
        self.n["k"] += 1
        self.blocks.append({"t": "h", "n": n, "s": s, "quelle": self.quelle, **({"auto": True} if auto else {})})

    def tidy(self, s):
        n = self.n
        for m in FREMD.finditer(s):
            self.warn.append("… " + s[max(0, m.start() - 28):m.end() + 18] + " …")

        def zaehl(k, neu):
            def f(m):
                n[k] += 1
                return m.expand(neu)
            return f
        s = re.sub(r" {2,}", zaehl("s", " "), s)
        s = re.sub(r" +([,.;:!?])(?=\s|\Z)", zaehl("s", r"\1"), s)
        s = re.sub(r"\.{3,}", zaehl("e", "…"), s)
        # Gedankenstrich mit Leerzeichen; Abbruch und Stottern (»ich–«, »Mhh– ja«) bleiben eng am Wort
        s = re.sub(r" +(--?|—) +", zaehl("d", " – "), s)
        s = re.sub(r"—|(?<=\S)--(?=\S|\Z)", zaehl("d", "–"), s)
        s = re.sub(r'(^|[\s(»„"])_([^_]+)_(?=[\s.,;:!?)«“"]|\Z)', r"\1*\2*", s)
        o = quotes(s, self.q)
        n["q"] += sum(1 for x, y in zip(o, s) if x != y)
        return o

    def text(self, t, alles=False):
        """alles: bewusst behaltene Antwort, dann nichts mehr aussortieren."""
        def drop(p, w):
            return not alles and self.drop(p, w)
        t = re.sub(r"^[ \t]*(#{1,6} .*|\*\*[^*\n]+\*\*:?)[ \t]*$", r"\n\1\n", t, flags=re.M)
        frage = False
        for p in re.split(r"\n[ \t]*\n+", t) if re.search(r"\n[ \t]*\n", t) else t.split("\n"):
            p = re.sub(r"\s*\n\s*", " ", re.sub(r"^>\s?", "", p, flags=re.M)).strip()
            if not p:
                continue
            bar = re.sub(r"^[*_]+|[*_]+\Z", "", re.sub(r"^#+\s*", "", p))
            bar = re.sub(r"[*_]+(:?)\Z", r"\1", bar).strip()
            head = bool(re.match(r"#+\s", p))
            if ROLLE.match(bar):
                frage = bool(re.match(r"(user|you|du|human)", bar, I))
                self.n["b"] += 1
                continue
            if SZENE.match(p):
                self.szene()
                continue
            c, sd = KAPITEL.match(bar), NEBEN.match(bar)
            if (c or sd) and len(bar) < 100 and (head or p[0] in "*_" or (c and len(bar) < 70)):
                frage = False
                if self.letzter("b"):
                    self.blocks.pop()
                s = re.sub(r"[*_]+", "", c[3] if c else sd[2])
                self.kopf(c[1][0].upper() + c[1][1:].lower() + " " + c[2] if c else sd[1], self.tidy(s))
                continue
            if frage and drop(p, "Deine Anweisung"):
                continue
            if STEMPEL.match(bar) and drop(p, "Zeitstempel"):
                continue
            if (VORREDE.match(bar) and len(bar) < 220 and re.search(r"[:!]\Z|kapitel|geschichte|szene|fortsetzung|chapter|story", bar, I)
                    and drop(p, "Vorrede der KI")):
                continue
            if NACHFRAGE.match(bar) and len(bar) < 280 and drop(p, "Nachfrage der KI"):
                continue
            if head:
                if not self.title and not self.blocks:
                    self.title = self.tidy(bar)
                else:
                    self.kopf("", self.tidy(bar))
                continue
            self.blocks.append({"t": "p", "s": self.tidy(p)})

    def antworten(self, kap, teile):
        for j, k in enumerate(kap):
            nr, a, self.quelle = j + 1, k["text"], j
            eigene = False
            for z in a.split("\n"):
                s = re.sub(r"[*_]", "", re.sub(r"^#+\s*", "", z)).strip()
                if re.match(r"\s*(#|\*\*|kapitel|chapter)", z, I) and (KAPITEL.match(s) or NEBEN.match(s)):
                    eigene = True
                    break
            if not eigene:
                if teile == "kapitel":
                    self.kopf(f"Kapitel {nr}", "", True)
                elif nr == 1:
                    self.kopf("", "Anfang")
                else:
                    self.szene()
            else:
                self.szene()  # was vor der ersten Überschrift steht, gehört noch zum Kapitel davor
            start = len(self.blocks)
            self.text(a, k["alles"])
            for b in self.blocks[start:]:
                b.setdefault("quelle", j)
            if self.letzter("b"):
                self.blocks.pop()

    def fertig(self, teile):
        b = self.blocks
        while b and b[-1]["t"] == "b":
            b.pop()
        if b and b[0]["t"] != "h":
            b.insert(0, {"t": "h", "n": "", "s": self.title or "Anfang", "quelle": b[0].get("quelle")})
        if teile != "kapitel" and b and b[0].get("s") == "Anfang" and self.title:
            b[0]["s"] = self.title
        # Tragen nur manche Antworten eine Überschrift, passen deren Nummern nicht zu den übrigen: dann alle durchzählen
        zahl = [x for x in b if x["t"] == "h" and re.match(r"(Kapitel|Chapter) [0-9]+\Z", x["n"])]
        auto = [x.pop("auto", False) for x in zahl]
        if any(auto) and not all(auto):
            for i, x in enumerate(zahl, 1):
                x["n"] = f"{x['n'].split()[0]} {i}"
        return b


def _rein(t: str) -> str:
    t = re.sub(r"\r\n?", "\n", unicodedata.normalize("NFC", t))
    t = re.sub("[\u200b\u200c\u200d\ufeff\u00ad]", "", t)
    t = re.sub("[\u00a0\u202f]", " ", t)
    t = re.sub(r"<br\s*/?>", "\n", t, flags=I)
    return re.sub(r"""\\([*_#"'-])""", r"\1", t)


def kapitel_aus(blocks: list[dict]) -> list[dict]:
    """Blöcke nach Kapitelköpfen gruppieren."""
    out = []
    for b in blocks:
        if b["t"] == "h":
            out.append({"nummer": b["n"], "titel": b["s"], "kopf": b.get("quelle"), "quellen": {b.get("quelle")}, "bloecke": []})
        else:
            out[-1]["bloecke"].append({k: v for k, v in b.items() if k != "quelle"})
            out[-1]["quellen"].add(b.get("quelle"))
    return out


def _von(kapitel: list[dict], j: int) -> list[int]:
    """Kapitel, die aus Antwort j stammen. Eine Szene vor der ersten Überschrift zählt zum Kapitel davor."""
    return [i for i, x in enumerate(kapitel) if x["kopf"] == j] or [i for i, x in enumerate(kapitel) if j in x["quellen"]]


def format(raw: str, q="»", keep=(), teile="kapitel", wahl=None) -> dict:
    keep, wahl = set(keep), wahl or {}
    s = _Setzer(q, keep)
    meta = {"modelle": [], "zusammenfassung": "", "anweisungen": [], "fassungen": []}
    neu, kap, aeltere, fraglich = [], [], [], []
    raw = _rein(raw)
    sw = parse_sw(raw)
    if sw:
        s.title = sw["titel"]
        meta.update(auto=bool(AUTOTITEL.match(s.title)), erstellt=sw["erstellt"], geaendert=sw["geaendert"])
        frage, vgl, opt = "", Vergleich(), {}
        teil = {}
        for i, t in enumerate(sw["teile"]):
            if t["art"] == "antwort" and t["text"]:
                a, d = ohne_denken(t["text"])
                b, ende, o = schluss(a)
                teil[i] = (a, d, ist_gespraech(b), b, ende, o, vorspann(b)[0])
        erzaehlt = [x for x in teil.values() if not x[2]]
        mit = sum(1 for x in erzaehlt if x[6])
        muster = mit >= 3 and mit * 2 > len(erzaehlt)
        for i, t in enumerate(sw["teile"]):
            if t["art"] == "user":
                s.n["u"] += 1
                frage = t["text"]
                continue
            if t["art"] == "denken":
                s.n["t"] += 1
                continue
            if t["art"] == "summary":
                meta["zusammenfassung"] = t["text"]
                continue
            if t["art"] != "antwort" or not t["text"]:
                continue
            id = f"teil-{i}"
            a, d, gespraech, b, ende, o, vor = teil[i]
            auftrag, opt = mit_wahl(frage, opt), o
            if d:
                s.n["t"] += 1
            if gespraech:
                if s.drop(re.sub(r"\s+", " ", a), "Gespräch mit der KI", id):
                    continue
            else:
                weg = vor and (s.drop(re.sub(r"\s+", " ", vor), "Kommentar der KI", id + "-anfang") if muster else wahl.get(id + "-anfang") == "weg")
                if vor and not muster:
                    fraglich.append({"id": id + "-anfang", "wahl": "weg" if weg else "text", "p": vor[:400], "folgt": vorspann(b)[1][:200]})
                if ende and s.drop(re.sub(r"\s+", " ", ende), "Vorschläge der KI", id + "-ende"):
                    a = b
                if weg:
                    a = vorspann(a)[1]
            m = " · ".join(x for x in (t["modell"], t["stil"]) if x)
            if m and m not in meta["modelle"]:
                meta["modelle"].append(m)
            info = {"anweisung": auftrag, "modell": t["modell"], "persoenlichkeit": t["stil"], "zeit": t["zeit"]}
            e = vgl.pruefe(a, frage, kap)
            if e:
                # Vorschlag: eindeutige Fälle ersetzen, unklare bleiben eigenes Kapitel, damit nichts verloren geht
                von, k = e["von"], kap[e["ziel"]]
                moeglich = ["stelle", "ersetzt", "eigen"] if von else ["ersetzt", "eigen"]
                w = wahl.get(id) or ("eigen" if e["art"] == "unklar" else e["art"])
                if w not in moeglich:
                    w = "eigen"
                A = absaetze(k["text"])
                neu.append({"id": id, "kapitel": e["ziel"] + 1, "art": e["art"], "wahl": w, "anweisung": frage, "moeglich": moeglich,
                            "vorher": " ".join(A[von[0]:von[1] + 1]) if von else "",
                            "nachher": " ".join(p for p in absaetze(a) if not p.endswith(":")) if von else ""})
                if w != "eigen":
                    k["alt"].append({"text": k["text"], **k["info"]})
                    if w == "stelle":
                        A[von[0]:von[1] + 1] = [p for j, p in enumerate(absaetze(a))
                                                if not (j == 0 and VORREDE.match(p) and p.endswith(":"))]
                        k["text"] = "\n\n".join(A)
                    else:  # eine Neufassung ohne Überschrift behält den Titel
                        k["text"] = "\n\n".join([*([] if kopfzeilen(a) else kopfzeilen(k["text"])[:1]), a])
                    k["info"] = info
                    continue
            kap.append({"text": a, "info": info, "alles": id in keep, "alt": []})
        for j, k in enumerate(kap):
            meta["anweisungen"].append({"kapitel": j + 1, **k["info"]})
            meta["fassungen"] += [{"kapitel": j + 1, **f} for f in k["alt"]]
        s.antworten(kap, teile)
        s.title = quotes(s.title, q)
    else:
        s.text(raw)
    blocks = s.fertig(teile)
    kapitel = kapitel_aus(blocks)
    # Ältere Fassungen so setzen, wie das ganze Kapitel damals aussah. Das gilt auch, wenn Antworten als Szenen zusammenhängen.
    for j, k in enumerate(kap):
        for f in k["alt"]:
            h = _Setzer(q, keep)
            h.title = s.title
            h.antworten([{**x, "text": f["text"]} if i == j else x for i, x in enumerate(kap)], teile)
            frueher = kapitel_aus(h.fertig(teile))
            alt, ziele = [frueher[i] for i in _von(frueher, j)], _von(kapitel, j)
            for i, x in enumerate(alt):
                if ziele:
                    aeltere.append({"kapitel": ziele[min(i, len(ziele) - 1)], "nummer": x["nummer"], "titel": x["titel"],
                                    "bloecke": x["bloecke"], **{a: f[a] for a in ("anweisung", "modell", "persoenlichkeit", "zeit")}})
    namen = {x["id"]: ": ".join(t for t in (kapitel[i]["nummer"], kapitel[i]["titel"]) if t) for x in neu for i in _von(kapitel, x["kapitel"] - 1)[:1]}
    for x in kapitel:
        kopf = x.pop("kopf")
        j = min((i for i in x.pop("quellen") if i is not None), default=None) if kopf is None else kopf
        x["info"] = kap[j]["info"] if j is not None else {}
    return {"title": s.title, "blocks": [{k: v for k, v in b.items() if k != "quelle"} for b in blocks], "n": s.n, "gone": s.gone,
            "warn": s.warn, "meta": meta, "neu": neu, "namen": namen, "fraglich": fraglich, "sw": bool(sw), "kapitel": kapitel, "aeltere": aeltere}
