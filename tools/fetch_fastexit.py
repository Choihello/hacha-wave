"""서울교통공사 빠른하차정보 API(data.go.kr 15143840)에서 4호선 전체를 받아 tools/src/fastexit_line4.json으로 둔다.
키는 .env의 DATA_GO_KR_KEY(저장소에 올리지 않는다). usage: python tools/fetch_fastexit.py"""
import os, json, urllib.request, urllib.parse
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
key = dict(l.strip().split('=', 1) for l in open(os.path.join(ROOT, '.env')) if '=' in l and not l.startswith('#'))['DATA_GO_KR_KEY']
rows, page = [], 1
while True:
    q = urllib.parse.urlencode({'serviceKey': key, 'pageNo': page, 'numOfRows': 500, 'dataType': 'JSON', 'lineNm': '4'})
    d = json.load(urllib.request.urlopen('https://apis.data.go.kr/B553766/inout/getFstExit?' + q, timeout=40))['response']
    assert d['header']['resultCode'] == '00', d['header']
    it = d['body']['items']['item']; rows += it
    if len(rows) >= int(d['body']['totalCount']) or not it: break
    page += 1
json.dump(rows, open(os.path.join(ROOT, 'tools', 'src', 'fastexit_line4.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(len(rows), '건')
