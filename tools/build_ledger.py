"""에스컬레이터 부하 장부용 목록 만들기.
입력(tools/src): 에스컬레이터 설치현황 CSV(data.go.kr 15044260) · 빠른하차정보(15143840, fetch_fastexit.py) · 승강기설치정보(15151216, fetch_install.py)
출력: docs/data/escalators.json — 4호선 승강장에서 내린 사람을 실어 나가는 에스컬레이터, 그 앞 문, 폭, 설치 연도
usage: python tools/build_ledger.py
- 어느 방향 열차의 몇 번 문 앞인지는 빠른하차정보를 따른다(승강기 고유번호로 잇는다). 한 대가 두 방향 문에 다 나오면 섬식 승강장이다.
- 승강장 층에서 출발하는 것만 '내린 사람을 실어 나가는' 것으로 센다(지하역은 가장 깊은 층, 지상역은 가장 높은 층이 승강장). 대합실 것은 뺀다.
- 설치 연도는 승강기설치정보의 가장 최근 설치일자(기계를 바꾼 날)다."""
import os, json
import pandas as pd
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SRC = os.path.join(ROOT, 'tools', 'src')
ORDER = ['진접', '오남', '별내별가람', '당고개', '상계', '노원', '창동', '쌍문', '수유', '미아', '미아사거리', '길음', '성신여대입구', '한성대입구', '혜화',
         '동대문', '동대문역사문화공원', '충무로', '명동', '회현', '서울역', '숙대입구', '삼각지', '신용산', '이촌', '동작', '총신대입구', '사당']
RENAME = {'불암산': '당고개'}; YEAR = 2026
d = pd.read_csv(os.path.join(SRC, '서울교통공사_에스컬레이터설치현황_20260901.csv'), encoding='cp949'); d.columns = [c.replace(' ', '') for c in d.columns]
x = d[d['호선'] == '4호선'].copy()
x['st'] = x['역명'].str.replace(r'\(.*\)', '', regex=True).str.strip()
basis = str(x['데이터기준일자'].iloc[0])
def fl(g, n):
    n = str(n).strip(); v = 1.5 if n == 'M' else float(n)
    return v if g.strip() == '지상' else -v
x['s'] = [fl(a, b) for a, b in zip(x['시작층(지상_지하)'], x['시작층(운행역층)'])]
x['e'] = [fl(a, b) for a, b in zip(x['종료층(지상_지하)'], x['종료층(운행역층)'])]
x['concourse'] = x['시작층(상세위치)'].str.contains('대합실')
fx = pd.DataFrame(json.load(open(os.path.join(SRC, 'fastexit_line4.json'), encoding='utf-8')))
fx = fx[(fx.plfmCmgFac == '에스컬레이터') & fx.qckgffVhclDoorNo.str[0].str.isdigit()]
inst = json.load(open(os.path.join(SRC, 'escalator_install.json'), encoding='utf-8'))
out = []; n_platform = 0
for st, g in x[x.st.isin(ORDER)].groupby('st'):
    i = ORDER.index(st)
    p = g[g['승강기일련번호'].isin(fx.elvtrNo) & ~g.concourse]          # 승강장에 닿는 것
    if p.empty: continue
    n_platform += len(p)
    plat = p[['s', 'e']].min().min() if (p[['s', 'e']] < 0).any().any() else p[['s', 'e']].max().max()
    for r in p[p.s == plat].itertuples():
        serial = getattr(r, '승강기일련번호')
        sv = sorted({(a.upbdnbSe, a.qckgffVhclDoorNo) for a in fx[fx.elvtrNo == serial].itertuples() if RENAME.get(a.stnNm, a.stnNm) == st})
        serves = [{'dir': dr, 'car': int(dn.split('-')[0]), 'door': int(dn.split('-')[1])} for dr, dn in sv]
        ins = inst.get(serial) or {}; y = int(ins['installed'][:4]) if ins.get('installed') else None
        out.append({'sid': f's{i:02d}', 'station': st, 'no': int(getattr(r, '_4')), 'serial': serial, 'width': int(getattr(r, '승강기형폭')),
                    'up': bool(r.e > r.s), 'island': len({s['dir'] for s in serves}) > 1, 'serves': serves,
                    'year': y, 'age': None if y is None else YEAR - y, 'installed': ins.get('installed'), 'maker': ins.get('maker')})
old = sum(1 for v in inst.values() if v and v.get('installed') and YEAR - int(v['installed'][:4]) >= 20)
json.dump({'basis': basis, 'total_line4': int(len(x)), 'platform': n_platform, 'old20_line4': old, 'year': YEAR, 'list': out},
          open(os.path.join(ROOT, 'docs', 'data', 'escalators.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('4호선', len(x), '대 · 승강장', n_platform, '대 · 장부', len(out), '대 · 20년 넘은 것(4호선 전체)', old, '· 기준일', basis)
for o in out: print(o['station'], f"{o['no']}호기", o['width'], o['year'], f"{o['age']}년", '섬식' if o['island'] else '', ' / '.join(f"{s['dir']} {s['car']}-{s['door']}" for s in o['serves']))
