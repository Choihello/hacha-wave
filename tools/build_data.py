"""하차 파도 지도 웹 서비스용 데이터 만들기.
입력: 공모전 작업 폴더의 analysis/ (wave_v2_events.pkl · public_wide.pkl — 둘 다 공공데이터포털 「4호선 열차 칸별 혼잡도」 공개본에서 만든 것)
출력: docs/data/map.json(역·방향·15분대 지도), docs/data/alerts.json(역별 큰 파도 예측 성능), docs/data/replay/<역>_<방향>.json(재생용 열차별 기록)
usage: python tools/build_data.py <analysis dir> [docs dir]
정의는 공모전 발표자료와 같다: 하차 = 정차 전후 칸별 혼잡도 감소분 × 1.6명(센서 추정), 칸 순서 1 = 선두.
예측 = 3역 전 출발 하중 × 6월 같은 시간대 하차율, 6월로 정하고 7월로 평가한다."""
import sys, os, json
import numpy as np, pandas as pd

A = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'docs')
HERE = os.path.dirname(os.path.abspath(__file__))
C = list(range(1, 11)); OFF = [f'off{k}' for k in C]
ORDER = ['진접', '오남', '별내별가람', '당고개', '상계', '노원', '창동', '쌍문', '수유', '미아', '미아사거리', '길음', '성신여대입구', '한성대입구', '혜화',
         '동대문', '동대문역사문화공원', '충무로', '명동', '회현', '서울역', '숙대입구', '삼각지', '신용산', '이촌', '동작', '총신대입구', '사당']
TRANSFER = {'노원': ['7'], '창동': ['1'], '성신여대입구': ['우이신설'], '동대문': ['1'], '동대문역사문화공원': ['2', '5'], '충무로': ['3'],
            '서울역': ['1', '공항', '경의중앙'], '삼각지': ['6'], '이촌': ['경의중앙'], '동작': ['9'], '총신대입구': ['7'], '사당': ['2']}
SID = {s: f's{i:02d}' for i, s in enumerate(ORDER)}
DIRS = ['하행', '상행']; S0, S1 = 24, 92            # 15분 칸: 06:00~23:00
MIN_PEAK = 100                                       # 큰 파도 예측을 보여 줄 역: 6월 평일 피크 2시간 평균 하차 100명 이상

e = pd.read_pickle(os.path.join(A, 'wave_v2_events.pkl'))
e = e[e.cur.isin(ORDER) & e.aligned].copy()
e['slot'] = e.ts.dt.hour * 4 + e.ts.dt.minute // 15
e = e[(e.slot >= S0) & (e.slot < S1)]
e['si'] = e.cur.map({s: i for i, s in enumerate(ORDER)})
e['month'] = e.ts.dt.month

# ---------- 3역 전 출발 하중(공개본에서 직접) ----------
w = pd.read_pickle(os.path.join(A, 'public_wide.pkl')).sort_values(['train', 'ts']).reset_index(drop=True)
oi = {s: i for i, s in enumerate(ORDER + ['남태령'])}
w['ci'] = w.cur.map(oi); w['ni'] = w.nxt.map(oi); w = w.dropna(subset=['ci', 'ni']).reset_index(drop=True)
w['dir'] = np.where(w.ni > w.ci, '하행', '상행')
gg = w.groupby('train'); P1, P3 = gg.shift(1), gg.shift(3)
d1 = (w.ts - P1.ts).dt.total_seconds(); d3 = (w.ts - P3.ts).dt.total_seconds()
w['L3'] = np.nansum(P3[C].values, 1) * 1.6
arr = np.where(w.ci > P1.ci, '하행', '상행')            # 도착 방향(종착역은 떠나는 방향이 반대라 도착 기준으로 본다)
w['k3'] = ((P1.nxt == w.cur) & d1.between(60, 420) & (P3['dir'] == arr) & d3.between(180, 1260) & P3[C].notna().all(axis=1)).values
w['lead'] = d3
w['up3'] = P3.cur
e = e.merge(w[['train', 'ts', 'L3', 'k3', 'lead', 'up3']], on=['train', 'ts'], how='left')
e['k3'] = e.k3.fillna(False).astype(bool)
print('정차', len(e), '3역 전 값이 붙은 정차', int(e.k3.sum()))

# ---------- 1) 지도: 요일 구분 × 방향 × 역 × 15분대 ----------
def r1(v): return round(float(v), 1)
m = {}
for dt, wd in [('wd', True), ('we', False)]:
    for d in DIRS:
        x = e[(e.wd == wd) & (e.dir == d)]
        n = np.zeros((len(ORDER), S1 - S0), int); tot = np.zeros_like(n, float); p90 = np.zeros_like(tot); on = np.zeros_like(tot)
        cars = np.zeros((len(ORDER), S1 - S0, 10))
        for (si, sl), g in x.groupby(['si', 'slot']):
            n[si, sl - S0] = len(g); tot[si, sl - S0] = g.off.mean(); p90[si, sl - S0] = g.off.quantile(.9); on[si, sl - S0] = g.on.mean()
            cars[si, sl - S0] = g[OFF].mean().values
        m[f'{dt}_{d}'] = {'n': n.tolist(), 'tot': np.round(tot).astype(int).tolist(), 'p90': np.round(p90).astype(int).tolist(),
                          'on': np.round(on).astype(int).tolist(), 'cars': [[[r1(v) for v in c] for c in s] for s in cars]}
term = {}
for d in DIRS:
    t = e[e.dir == d].groupby('cur').turn.mean()
    term[d] = [s for s in ORDER if t.get(s, 0) > 0.5]
# 문-계단 위치: 서울교통공사 빠른하차정보 API(tools/fetch_fastexit.py로 받은 4호선 전체). 역 이름은 혼잡도 자료 쪽에 맞춘다
RENAME = {'불암산': '당고개'}
fast = {}
for r in json.load(open(os.path.join(HERE, 'src', 'fastexit_line4.json'), encoding='utf-8')):
    st = RENAME.get(r['stnNm'], r['stnNm'])
    if st not in SID or not r['qckgffVhclDoorNo'][0].isdigit(): continue
    car, door = map(int, r['qckgffVhclDoorNo'].split('-'))
    o = fast.setdefault(st, {}).setdefault(r['upbdnbSe'], {'toward': RENAME.get(r['drtnInfo'], r['drtnInfo']), 'fac': []})
    o['fac'].append([r['plfmCmgFac'], car, door, r.get('elvtrNo') or ''])
# 에스컬레이터가 승강장에서 나가는 것인지 들어오는 것인지: 설치현황의 운행 층으로 가린다(대합실 것은 승강장 시설에서 뺀다)
_e = pd.read_csv(os.path.join(HERE, 'src', '서울교통공사_에스컬레이터설치현황_20260901.csv'), encoding='cp949'); _e.columns = [c.replace(' ', '') for c in _e.columns]
_e = _e[_e['호선'] == '4호선'].copy(); _e['st'] = _e['역명'].str.replace(r'\(.*\)', '', regex=True).str.strip()
def _fl(g, n):
    n = str(n).strip(); v = 1.5 if n == 'M' else float(n)
    return v if g.strip() == '지상' else -v
_e['s'] = [_fl(a, b) for a, b in zip(_e['시작층(지상_지하)'], _e['시작층(운행역층)'])]; _e['e'] = [_fl(a, b) for a, b in zip(_e['종료층(지상_지하)'], _e['종료층(운행역층)'])]
_e['cc'] = _e['시작층(상세위치)'].str.contains('대합실')
_listed = {f[3] for v in fast.values() for o in v.values() for f in o['fac'] if f[0] == '에스컬레이터'}
ESOUT = {}                                             # 일련번호 → True(나감) / False(들어옴) / 'cc'(대합실)
for st, g in _e.groupby('st'):
    p = g[g['승강기일련번호'].isin(_listed) & ~g.cc]
    for r in g[g['승강기일련번호'].isin(_listed) & g.cc].itertuples(): ESOUT[getattr(r, '승강기일련번호')] = 'cc'
    if p.empty: continue
    plat = p[['s', 'e']].min().min() if (p[['s', 'e']] < 0).any().any() else p[['s', 'e']].max().max()
    for r in p.itertuples(): ESOUT[getattr(r, '승강기일련번호')] = 'cc' if plat not in (r.s, r.e) else bool(r.s == plat)   # 승강장에 닿지 않는 것도 뺀다
for v in fast.values():
    for o in v.values():
        o['fac'] = [[t, c, d, (ESOUT.get(sn) if t == '에스컬레이터' else None)] for t, c, d, sn in o['fac'] if ESOUT.get(sn) != 'cc']
ORDF = {'엘리베이터': 0, '에스컬레이터': 1, '계단': 2}
for v in fast.values():
    for o in v.values(): o['fac'].sort(key=lambda f: (ORDF.get(f[0], 3), f[1], f[2], f[3] is False))
fac = {}
for s, v in fast.items():
    fac[SID[s]] = {}
    for d, o in v.items():
        seen = []; [seen.append(f) for f in o['fac'] if f not in seen]
        fac[SID[s]][d] = {'toward': o['toward'], 'fac': [dict({'type': t, 'car': c, 'door': dr}, **({'out': out} if out is not None else {})) for t, c, dr, out in seen]}
days = sorted(e.date.astype(str).unique())
stations = [{'id': SID[s], 'name': s, 'transfer': TRANSFER.get(s, [])} for s in ORDER]

# ---------- 2) 역별 큰 파도 예측(평일) ----------
alerts = {}; models = {}
for s in ORDER:
    for d in DIRS:
        x = e[(e.cur == s) & (e.dir == d)]
        if len(x) < 500: continue
        xw = x[x.wd]; jun = xw[xw.month == 6]; jul = xw[xw.month == 7]
        hm = jun.groupby(jun.ts.dt.hour).off.mean()
        best = max(range(6, 22), key=lambda h: hm.get(h, 0) + hm.get(h + 1, 0))
        pk = [best, best + 1]
        # 시간대별 하차율(6월): 평일·주말 따로, 표본이 적으면 평일 값으로
        rk = {}
        for dt, wd in [('wd', True), ('we', False)]:
            j = x[(x.month == 6) & (x.wd == wd) & x.k3]
            for h, g in j.groupby(j.ts.dt.hour):
                if len(g) >= 15 and g.L3.sum() > 0: rk[(dt, h)] = g.off.sum() / g.L3.sum()
        # 평일 피크 2시간은 발표자료와 같이 두 시간을 묶은 하차율 하나를 쓴다(시간별로 나누면 평균 오차는 줄지만 큰 파도를 더 놓친다)
        jp = xw[(xw.month == 6) & xw.ts.dt.hour.isin(pk) & xw.k3]
        if len(jp) >= 30 and jp.L3.sum() > 0:
            for h in pk: rk[('wd', h)] = jp.off.sum() / jp.L3.sum()
        def pred(df):
            dt = np.where(df.wd, 'wd', 'we'); h = df.ts.dt.hour.values
            r = np.array([rk.get((a, b), rk.get(('wd', b), np.nan)) for a, b in zip(dt, h)])
            return np.where(df.k3.values, df.L3.values * r, np.nan)
        x = x.assign(pred=pred(x))
        junp = x[x.wd & (x.month == 6) & x.ts.dt.hour.isin(pk)]; julp = x[x.wd & (x.month == 7) & x.ts.dt.hour.isin(pk)]
        peak_mean = float(junp.off.mean()) if len(junp) else 0
        model = {'peak': pk, 'peak_mean': round(peak_mean), 'on': False}
        if peak_mean >= MIN_PEAK and junp.pred.notna().sum() >= 100 and julp.pred.notna().sum() >= 100:
            thr_big = float(junp.off.quantile(.9))
            # 경보 기준: 6월 평일 피크의 큰 파도 가운데 90%를 잡는 가장 높은 값(6월만 보고 정한다)
            jb = np.sort(junp[junp.pred.notna() & (junp.off > thr_big)].pred.values)
            thr_alert = float(jb[int(np.floor(len(jb) * 0.10))]) - 0.5
            ev = julp[julp.pred.notna()]
            truth = ev.off > thr_big; al = ev.pred > thr_alert
            tp, fp, fn = int((al & truth).sum()), int((al & ~truth).sum()), int((~al & truth).sum())
            ndays = ev.date.nunique()
            model.update({'on': True, 'thr_big': round(thr_big), 'thr_alert': round(thr_alert), 'up3': ev.up3.mode().iat[0],
                          'lead_med': int(ev.lead.median()), 'n': len(ev), 'big': tp + fn, 'alerts': tp + fp, 'tp': tp, 'fp': fp, 'fn': fn,
                          'recall': round(tp / max(tp + fn, 1), 2), 'precision': round(tp / max(tp + fp, 1), 2),
                          'mae_base': round(float((ev.off - peak_mean).abs().mean())), 'mae_pred': round(float((ev.off - ev.pred).abs().mean())),
                          'alerts_per_day': round((tp + fp) / max(ndays, 1), 1), 'false_per_day': round(fp / max(ndays, 1), 1)})
            alerts[f'{SID[s]}_{d}'] = {'station': s, 'dir': d, **model}
        models[(s, d)] = (model, x)

# ---------- 3) 재생: 문·계단 자료가 있는 역 ----------
os.makedirs(os.path.join(OUT, 'data', 'replay'), exist_ok=True)
replay_index = {}
for s in fast:
    for d in DIRS:
        if (s, d) not in models or d not in fast[s]: continue
        model, x = models[(s, d)]
        if model['peak_mean'] < 60: continue
        x = x.sort_values('ts')
        di = {dd: i for i, dd in enumerate(days)}
        ev = []
        for r in x.itertuples():
            p = None if np.isnan(r.pred) else int(round(r.pred))
            ev.append([di[str(r.date)], r.ts.hour * 3600 + r.ts.minute * 60 + r.ts.second, r.train, int(round(r.off)),
                       p, None if p is None else int(r.lead)] + [int(round(getattr(r, k))) for k in OFF])
        # 날짜별 요약(재생할 날을 고를 때 쓴다)
        dsum = {}
        if model['on']:
            for dd, g in x[x.ts.dt.hour.isin(model['peak'])].groupby(x.date.astype(str)):
                dsum[dd] = [int(len(g)), int((g.off > model['thr_big']).sum()), int((g.pred > model['thr_alert']).sum())]
        key = f'{SID[s]}_{d}'
        json.dump({'station': s, 'dir': d, 'toward': fast[s][d]['toward'], 'days': days, 'model': model, 'dsum': dsum,
                   'facilities': fac[SID[s]][d]['fac'], 'ev': ev},
                  open(os.path.join(OUT, 'data', 'replay', key + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        replay_index[key] = {'peak': model['peak'], 'on': model['on']}

json.dump({'stations': stations, 'dirs': DIRS, 'slot0': S0, 'slots': S1 - S0, 'terminus': term, 'fac': fac, 'days': [days[0], days[-1], len(days)],
           'trains': int(e.train.nunique()), 'stops': int(len(e)), 'replay': replay_index, 'm': m},
          open(os.path.join(OUT, 'data', 'map.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
json.dump(alerts, open(os.path.join(OUT, 'data', 'alerts.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

print('종착:', term)
print('재생 가능:', list(replay_index))
print(f"{'역':<10}{'방향':<4}{'피크':<7}{'평균':>5}{'n':>5}{'큰':>4}{'경보':>4}{'적중':>4}{'헛':>4}{'놓침':>4}{'재현':>6}{'정밀':>6}{'오차':>10}{'일경보':>6}")
for k, a in sorted(alerts.items(), key=lambda kv: -kv[1]['peak_mean']):
    print(f"{a['station']:<10}{a['dir']:<4}{a['peak'][0]:02d}~{a['peak'][1]+1:02d}  {a['peak_mean']:>5}{a['n']:>5}{a['big']:>4}{a['alerts']:>4}{a['tp']:>4}{a['fp']:>4}{a['fn']:>4}{a['recall']:>6}{a['precision']:>6}{a['mae_base']:>5}→{a['mae_pred']:<4}{a['alerts_per_day']:>6}")
for f in ['map.json', 'alerts.json']: print(f, os.path.getsize(os.path.join(OUT, 'data', f)) // 1024, 'KB')
