#!/usr/bin/env python3
"""Convertit les PDF des dossiers « photos » du site en images JPG lisibles par la page.

Usage :  cd ~/Downloads/Portfolio_web  puis  python3 pdf_en_images.py

- Chaque PDF de photos/ (page 1) devient un JPG du même nom, par ex. « Carte avant.pdf » -> « Carte avant.jpg ».
- Le PDF d'origine est déplacé dans _pdf_sources/ (même arborescence) : rien n'est supprimé,
  et il n'alourdit plus le dossier du site. Ne mets pas _pdf_sources en ligne.
- Les dossiers books/ ne sont pas touchés.
- Relancer le script ne refait rien : il ne traite que les PDF encore présents dans photos/.
Nécessite Ghostscript (brew install ghostscript). pypdf est optionnel (pip3 install pypdf).
"""
import os, shutil, subprocess, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCES = ROOT / "_pdf_sources"
COTE_MAX = 3200      # pixels sur le plus grand côté (net à l'écran, même en plein écran)
DPI_MAX, DPI_MIN = 300, 72
QUALITE = 92         # qualité JPEG

def ghostscript():
    for g in (shutil.which("gs"), "/opt/homebrew/bin/gs", "/usr/local/bin/gs"):
        if g and os.path.exists(g):
            return g
    return None

def dpi_pour(pdf):
    try:
        from pypdf import PdfReader
        p = PdfReader(str(pdf)).pages[0]
        box = p.cropbox or p.mediabox
        w, h = float(box.width), float(box.height)
        if p.get("/Rotate", 0) % 180:
            w, h = h, w
        return max(DPI_MIN, min(DPI_MAX, round(COTE_MAX * 72 / max(w, h))))
    except Exception:
        return 150

def mo(n):
    return f"{n/1e6:.2f} Mo"

def main():
    gs = ghostscript()
    if not gs:
        sys.exit("Ghostscript introuvable. Installe-le avec : brew install ghostscript")
    pdfs = []
    for d in sorted(ROOT.iterdir()):
        if not d.is_dir() or d.name.startswith(("_", ".")):
            continue
        for f in sorted(d.rglob("*")):
            if f.suffix.lower() == ".pdf" and "photos" in [p.lower() for p in f.relative_to(d).parts[:-1]] \
               and "books" not in [p.lower() for p in f.relative_to(d).parts] and "book" not in [p.lower() for p in f.relative_to(d).parts]:
                pdfs.append(f)
    if not pdfs:
        print("Aucun PDF à convertir dans les dossiers photos/.")
        return
    total_av = total_ap = 0
    for pdf in pdfs:
        rel = pdf.relative_to(ROOT)
        nom = unicodedata.normalize("NFC", pdf.stem)
        out = pdf.with_name(pdf.stem + ".jpg")
        dpi = dpi_pour(pdf)
        tmp = out.with_name("." + out.name + ".tmp.jpg")
        cmd = [gs, "-q", "-dNOPAUSE", "-dBATCH", "-dSAFER", "-dFirstPage=1", "-dLastPage=1",
               "-dUseCropBox", "-sDEVICE=jpeg", f"-dJPEGQ={QUALITE}", f"-r{dpi}",
               "-dTextAlphaBits=4", "-dGraphicsAlphaBits=4", f"-sOutputFile={tmp}", str(pdf)]
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0 or not tmp.exists() or tmp.stat().st_size == 0:
            print(f"!! {rel} : échec de la conversion ({(r.stderr or '').strip()[:200]})")
            if tmp.exists(): tmp.unlink()
            continue
        for ext in (".jpg", ".jpeg", ".png", ".webp", ".JPG", ".PNG"):
            old = pdf.with_name(pdf.stem + ext)
            if old.exists() and old != out:
                print(f"   (une image « {old.name} » existe déjà : elle est remplacée par la conversion du PDF)")
                dst = SOURCES / old.relative_to(ROOT)
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(old), str(dst))
        os.replace(tmp, out)
        av, ap = pdf.stat().st_size, out.stat().st_size
        dst = SOURCES / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(pdf), str(dst))
        total_av += av; total_ap += ap
        print(f"OK {rel}  ->  {out.name}   ({mo(av)} -> {mo(ap)}, {dpi} dpi)")
    print(f"\nTerminé : {mo(total_av)} de PDF -> {mo(total_ap)} d'images.")
    print("Les PDF d'origine sont dans _pdf_sources/ (à garder sur ton ordinateur, pas à mettre en ligne).")
    print("Tu peux ensuite lancer optimize_images.py si une image dépasse ta limite.")

if __name__ == "__main__":
    main()
