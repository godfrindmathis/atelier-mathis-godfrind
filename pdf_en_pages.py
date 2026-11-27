#!/usr/bin/env python3
"""Découpe oupeye/book/Booklet.pdf en pages JPG pour le booklet feuilletable de la page Oupeye.

Usage :  cd ~/Downloads/Portfolio_web  puis  python3 pdf_en_pages.py

- Résultat : oupeye/books/booklet/1.jpg, 2.jpg, ... (une image par page, 900 px de large, qualité 85).
- Le PDF n'est pas modifié. Relancer le script ne refait que les pages manquantes.
Nécessite Ghostscript (brew install ghostscript).
"""
import os, shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PDF = next((p for p in (ROOT/"oupeye"/"book"/"Booklet.pdf", ROOT/"oupeye"/"books"/"Booklet.pdf") if p.exists()), None)
OUT = ROOT / "oupeye" / "books" / "booklet"
LARGEUR = 900   # pixels par page
QUALITE = 85

gs = next((g for g in (shutil.which("gs"), "/opt/homebrew/bin/gs", "/usr/local/bin/gs") if g and os.path.exists(g)), None)
if not gs: sys.exit("Ghostscript introuvable : brew install ghostscript")
if not PDF: sys.exit("oupeye/book/Booklet.pdf introuvable")

try:
    from pypdf import PdfReader
    r = PdfReader(str(PDF)); n = len(r.pages); box = r.pages[0].cropbox or r.pages[0].mediabox
    dpi = max(72, round(LARGEUR * 72 / float(box.width)))
except Exception:
    n, dpi = 134, 154
OUT.mkdir(parents=True, exist_ok=True)
fait = 0
for i in range(1, n + 1):
    f = OUT / f"{i}.jpg"
    if f.exists(): continue
    subprocess.run([gs, "-q", "-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=jpeg", f"-dJPEGQ={QUALITE}",
                    f"-r{dpi}", "-dUseCropBox", "-dTextAlphaBits=4", "-dGraphicsAlphaBits=4",
                    f"-dFirstPage={i}", f"-dLastPage={i}", f"-sOutputFile={f}", str(PDF)], check=True)
    fait += 1
    print(f"\r{i}/{n}", end="", flush=True)
print(f"\n{fait} page(s) créée(s) dans {OUT.relative_to(ROOT)}")
