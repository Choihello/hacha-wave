"""Paperlogy 글꼴을 사이트에 실제로 쓰는 글자만 남겨 woff2로 줄인다. 문구·역 이름을 고치면 다시 돌린다.
usage: python tools/build_fonts.py <Paperlogy ttf 폴더>"""
import sys, os, glob
from fontTools import subset
SRC = sys.argv[1]; ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); DOCS = os.path.join(ROOT, 'docs')
chars = set(chr(c) for c in range(0x20, 0x7F)) | set('·…—–~→←↑↓◀▶‹›❚×÷±%°「」『』“”‘’■●▮▲◆')
for pat in ('*.html', 'js/*.js', 'data/*.json', 'data/replay/*.json'):
    for p in glob.glob(os.path.join(DOCS, pat)):
        chars |= set(open(p, encoding='utf-8').read())
chars |= set('0123456789월화수목금토일년분초시명대번째칸역')
text = ''.join(sorted(c for c in chars if c >= ' '))
for w, name in [(400, '4Regular'), (500, '5Medium'), (700, '7Bold'), (800, '8ExtraBold')]:
    opt = subset.Options(); opt.flavor = 'woff2'; opt.layout_features = ['*']; opt.notdef_outline = True
    f = subset.load_font(os.path.join(SRC, f'Paperlogy-{name}.ttf'), opt)
    s = subset.Subsetter(opt); s.populate(text=text); s.subset(f)
    out = os.path.join(DOCS, 'fonts', f'Paperlogy-{w}.woff2'); subset.save_font(f, out, opt)
    print(out, os.path.getsize(out) // 1024, 'KB', len(text), '자')
