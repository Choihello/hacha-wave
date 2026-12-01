"""한국승강기안전공단 승강기설치정보 API(data.go.kr 15151216)에서 4호선 에스컬레이터의 설치일을 받아 tools/src/escalator_install.json으로 둔다.
입력: 에스컬레이터 설치현황 CSV의 승강기 일련번호. 키는 .env의 DATA_GO_KR_KEY. usage: python tools/fetch_install.py"""
import os, json, time, urllib.request, urllib.parse, csv
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
key = dict(l.strip().split('=', 1) for l in open(os.path.join(ROOT, '.env')) if '=' in l and not l.startswith('#'))['DATA_GO_KR_KEY']
src = os.path.join(ROOT, 'tools', 'src', '서울교통공사_에스컬레이터설치현황_20260901.csv')
rows = list(csv.reader(open(src, encoding='cp949'))); h = [c.replace(' ', '') for c in rows[0]]
serials = sorted({r[h.index('승강기일련번호')].strip() for r in rows[1:] if r[h.index('호선')] == '4호선'})
out = {}
for s in serials:
    q = urllib.parse.urlencode({'serviceKey': key, 'pageNo': 1, 'numOfRows': 20, 'elevator_no': s.replace('-', ''), '_type': 'json'})
    for attempt in range(3):
        try:
            d = json.load(urllib.request.urlopen('https://apis.data.go.kr/B553664/ElevatorInstallationService/getInstallationElvtrListV2?' + q, timeout=30))['response']; break
        except Exception as e: err = e; time.sleep(2)
    else: print(s, '실패', err); continue
    it = (d['body'].get('items') or {}).get('item') or []
    if isinstance(it, dict): it = [it]
    if not it: out[s] = None; continue
    last = max(it, key=lambda r: r.get('installationDe') or 0)
    out[s] = {'installed': str(last.get('installationDe') or ''), 'first': str(last.get('frstInstallationDe') or ''), 'maker': last.get('companyNm'),
              'place': last.get('installationPlace'), 'bld': last.get('buldNm'), 'speed': last.get('ratedSpeed'), 'records': len(it)}
    time.sleep(0.15)
json.dump(out, open(os.path.join(ROOT, 'tools', 'src', 'escalator_install.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(len(serials), '대 조회 ·', sum(v is not None for v in out.values()), '대 응답')
