#!/usr/bin/env python3
# مقارنة صور old/ و new/ بالبكسل: نسبة البكسلات المختلفة لكل شاشة + صورة توضّح الاختلاف (diff-*.png)
#   python3 tests/e2e/visual-diff.py OUT_DIR [threshold_percent]
import sys, os
from PIL import Image, ImageChops

out = sys.argv[1]
limit = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
rows, bad = [], 0
for name in sorted(os.listdir(os.path.join(out, 'old'))):
    a = Image.open(os.path.join(out, 'old', name)).convert('RGB')
    b_path = os.path.join(out, 'new', name)
    if not os.path.exists(b_path):
        rows.append((name, None)); bad += 1; continue
    b = Image.open(b_path).convert('RGB')
    if a.size != b.size:
        b = b.resize(a.size)
    diff = ImageChops.difference(a, b).convert('L').point(lambda p: 255 if p > 24 else 0)
    changed = sum(1 for p in diff.getdata() if p)
    pct = 100.0 * changed / (a.size[0] * a.size[1])
    if pct > 0:
        mark = Image.blend(a, Image.new('RGB', a.size, (255, 0, 0)), 0.0)
        mark.paste((255, 0, 0), mask=diff)
        mark.save(os.path.join(out, 'diff-' + name))
    rows.append((name, pct))
    if pct > limit:
        bad += 1
for name, pct in rows:
    print(('MISSING ' if pct is None else ('CHANGED ' if pct > limit else 'same    ')) + name + ('' if pct is None else ' %.3f%%' % pct))
print('screens: %d, over %.2f%%: %d' % (len(rows), limit, bad))
sys.exit(1 if bad else 0)
