#!/bin/bash
# =====================================================================
#  site.command  —  le seul script dont tu as besoin
#  À placer dans le dossier du site (à côté de index.html et de photos/).
#  Double-clic pour lancer, Ctrl+C pour arrêter. Il fait, en continu :
#   1) photos .heic -> .jpg  (originaux rangés dans _originaux_heic)
#   2) photos trop grandes -> réduites à MAXPX pixels (côté le plus long)
#   3) génère photos/liste.js (la liste des photos lue par le site)
#   4) remplace index.html dès qu'un nouveau arrive dans ~/Downloads
#      et ouvre le site dans Safari
#  Le site s'ouvre ensuite par simple double-clic sur index.html :
#  plus besoin de serveur.
# =====================================================================
DIR="$(cd "$(dirname "$0")" && pwd)"
DL="$HOME/Downloads"
PH="$DIR/photos"
MAXPX=2000
QUALITE=80
MARK="$DIR/.maj_html"
MARKIMG="$DIR/.maj_images"
EXT='\.(jpe?g|png|webp|gif|avif)$'

touch "$MARK"
[ -e "$MARKIMG" ] || touch -t 200001010000 "$MARKIMG"

esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }

liste() {
  printf 'window.PHOTOS=['
  local sep="" d n fs f s2 top
  for d in "$PH"/*/; do
    [ -d "$d" ] || continue
    n="$(basename "$d")"
    case "$n" in .*|_*) continue;; esac
    fs="$(cd "$d" && ls -1 | grep -iE "$EXT" | LC_ALL=C sort)"
    [ -z "$fs" ] && continue
    printf '%s{"d":"%s","f":[' "$sep" "$(esc "$n")"
    s2=""
    while IFS= read -r f; do printf '%s"%s"' "$s2" "$(esc "$f")"; s2=","; done <<< "$fs"
    printf ']}'
    sep=","
  done
  top="$(cd "$PH" 2>/dev/null && ls -1p | grep -v / | grep -iE "$EXT" | LC_ALL=C sort)"
  if [ -n "$top" ]; then
    printf '%s{"d":"","f":[' "$sep"
    s2=""
    while IFS= read -r f; do printf '%s"%s"' "$s2" "$(esc "$f")"; s2=","; done <<< "$top"
    printf ']}'
  fi
  printf '];\n'
}

echo "Dossier du site : $DIR"
echo "Surveillance en cours… (Ctrl+C pour arrêter)"

while true; do
  # 1) HEIC -> JPG
  if [ -d "$PH" ]; then
    find "$PH" -type f \( -iname '*.heic' -o -iname '*.heif' \) 2>/dev/null | while IFS= read -r p; do
      sleep 1
      jpg="${p%.*}.jpg"
      if sips -Z "$MAXPX" -s format jpeg -s formatOptions "$QUALITE" "$p" --out "$jpg" >/dev/null 2>&1; then
        rel="${p#$DIR/}"
        mkdir -p "$DIR/_originaux_heic/$(dirname "$rel")"
        mv -f "$p" "$DIR/_originaux_heic/$rel"
        echo "Converti : $rel"
      else
        echo "Échec : $p"
      fi
    done

    # 2) réduction des images récentes trop grandes
    touch "$MARKIMG.new"
    find "$PH" -type f \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' \) -newer "$MARKIMG" 2>/dev/null | while IFS= read -r p; do
      w="$(sips -g pixelWidth "$p" 2>/dev/null | awk '/pixelWidth/{print $2}')"
      h="$(sips -g pixelHeight "$p" 2>/dev/null | awk '/pixelHeight/{print $2}')"
      if [ -n "$w" ] && [ -n "$h" ] && { [ "$w" -gt "$MAXPX" ] || [ "$h" -gt "$MAXPX" ]; }; then
        sips -Z "$MAXPX" "$p" >/dev/null 2>&1 && echo "Réduit : ${p#$DIR/}"
      fi
    done
    mv -f "$MARKIMG.new" "$MARKIMG"

    # 3) liste des photos
    liste > "$PH/.liste.tmp"
    if ! cmp -s "$PH/.liste.tmp" "$PH/liste.js" 2>/dev/null; then
      mv -f "$PH/.liste.tmp" "$PH/liste.js"
      echo "photos/liste.js mis à jour ($(date +%H:%M:%S))"
    else
      rm -f "$PH/.liste.tmp"
    fi
  fi

  # 4) nouvel index.html téléchargé
  f="$(ls -t "$DL"/index*.html 2>/dev/null | head -n 1)"
  if [ -n "$f" ] && [ "$f" -nt "$MARK" ]; then
    sleep 2
    mv -f "$f" "$DIR/index.html" && touch "$MARK"
    echo "index.html remplacé ($(date +%H:%M:%S))"
    osascript -e 'tell application "Safari"' -e 'activate' -e "open location \"file://$DIR/index.html\"" -e 'end tell'
  fi
  sleep 3
done
