#!/bin/sh
# Concatenate source parts into the single standalone HTML prototype.
cd "$(dirname "$0")"
OUT=../hand-in-hand-social-media-ai.html
{ cat src/01-head.html; for f in src/0[2-9]-*.js; do cat "$f"; printf '\n'; done; printf '</script>\n</body>\n</html>\n'; } > "$OUT"
echo "built $OUT ($(wc -c < "$OUT") bytes)"
