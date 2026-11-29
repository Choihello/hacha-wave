"""에스컬레이터 부하 장부용 목록 만들기.
입력: 공공데이터포털 「서울교통공사_에스컬레이터 설치현황」 CSV(15044260, cp949)
출력: docs/data/escalators.json — 4호선 승강장에서 내린 사람을 실어 나가는 에스컬레이터와 그 앞 문 위치
usage: python tools/build_ledger.py raw/escalator.csv
- '내부'이고 상세위치가 "○○ 방면 칸-문"인 것만 승강장 에스컬레이터로 본다(대합실 것은 뺀다).
- 승강장 층에서 출발하는 것만 '내린 사람을 실어 나가는' 것으로 센다(지하역은 가장 깊은 층, 지상역은 가장 높은 층이 승강장).
- 올라가는 것과 내려가는 것이 서로 맞은편 문 번호(칸 11-c, 문 5-d 안팎)로 적힌 짝이 있는 역은 섬식 승강장으로 보고, 그 역 에스컬레이터는 두 방향 열차를 모두 받는 것으로 친다."""
import sys, os, re, json
import pandas as pd
SRC = sys.argv[1]; ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORDER = ['진접', '오남', '별내별가람', '당고개', '상계', '노원', '창동', '쌍문', '수유', '미아', '미아사거리', '길음', '성신여대입구', '한성대입구', '혜화',
         '동대문', '동대문역사문화공원', '충무로', '명동', '회현', '서울역', '숙대입구', '삼각지', '신용산', '이촌', '동작', '총신대입구', '사당', '남태령']
d = pd.read_csv(SRC, encoding='cp949'); d.columns = [c.replace(' ', '') for c in d.columns]
x = d[d['호선'] == '4호선'].copy()
x['st'] = x['역명'].str.replace(r'\(.*\)', '', regex=True).str.strip()
x = x[x.st.isin(ORDER[:-1])]
basis = str(x['데이터기준일자'].iloc[0])
def fl(g, n):
    n = str(n).strip(); v = 1.5 if n == 'M' else float(n)
    return v if g.strip() == '지상' else -v
rows = []
for r in x.itertuples():
    loc = str(getattr(r, '_9'))  # 시작층(상세위치)
    m = re.match(r'^\s*(\S+)\s*방면\s*(\d+)-(\d)\s*$', loc)
    if not m or '대합실' in loc: continue
    rows.append({'st': r.st, 'no': int(getattr(r, '_4')), 'serial': getattr(r, '승강기일련번호'), 'width': int(getattr(r, '승강기형폭')),
                 's': fl(getattr(r, '_7'), getattr(r, '_8')), 'e': fl(getattr(r, '_10'), getattr(r, '_11')),
                 'toward': m.group(1), 'car': int(m.group(2)), 'door': int(m.group(3))})
out = []
for st, g in pd.DataFrame(rows).groupby('st'):
    i = ORDER.index(st); under = (g[['s', 'e']] < 0).any().any()
    plat = g[['s', 'e']].min().min() if under else g[['s', 'e']].max().max()
    leave = g[g.s == plat]; arrive = g[g.s != plat]
    # 섬식 여부는 역 단위로 본다: 올라가는 것과 내려가는 것이 맞은편 문 번호로 적힌 짝이 하나라도 있으면 섬식
    island = any(((arrive.car == 11 - r.car) & ((arrive.door - (5 - r.door)).abs() <= 1) & (arrive.toward != r.toward)).any() for r in leave.itertuples())
    for r in leave.itertuples():
        if r.toward == ORDER[i + 1]: dr = '하행'
        elif i > 0 and r.toward == ORDER[i - 1]: dr = '상행'
        else: print('방면을 알 수 없어 뺌:', st, r.no, r.toward); continue
        serves = [{'dir': dr, 'car': r.car, 'door': r.door}]
        if island: serves.append({'dir': '상행' if dr == '하행' else '하행', 'car': 11 - r.car, 'door': 5 - r.door})
        out.append({'sid': f's{i:02d}', 'station': st, 'no': r.no, 'serial': r.serial, 'width': r.width, 'up': bool(r.e > r.s), 'island': bool(island), 'serves': serves})
json.dump({'basis': basis, 'total_line4': int(len(x)), 'platform': len(rows), 'list': out},
          open(os.path.join(ROOT, 'docs', 'data', 'escalators.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('4호선', len(x), '대 · 승강장', len(rows), '대 · 장부', len(out), '대 · 기준일', basis)
for o in out: print(o['station'], f"{o['no']}호기", o['width'], '올라감' if o['up'] else '내려감', '섬식' if o['island'] else '', ' / '.join(f"{s['dir']} {s['car']}-{s['door']}" for s in o['serves']))
