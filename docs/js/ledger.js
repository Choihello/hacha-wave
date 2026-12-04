// 하차 파도 지도 · 에스컬레이터 부하 장부
const $ = id => document.getElementById(id);
const [D, E] = await Promise.all([fetch('data/map.json').then(r => r.json()), fetch('data/escalators.json').then(r => r.json())]).catch(e => { $('ledger').innerHTML = '<div class="failbox">자료를 받아 오지 못했어요. 연결을 확인하고 다시 눌러 주세요.<br><button class="btn" onclick="location.reload()">다시 받기</button></div>'; throw e; });
const S0 = D.slot0, NSLOT = D.slots, MINN = 5;
const hhmm = sl => { const q = sl + S0; return String(q / 4 | 0).padStart(2, '0') + ':' + String(q % 4 * 15).padStart(2, '0'); };
const CAP = { 1200: 150, 800: 100 };
const near = (c, car) => c[car - 1] + .5 * (c[car - 2] ?? 0) + .5 * (c[car] ?? 0);
const STOPS = [[0, [239, 235, 228]], [20, [250, 221, 208]], [60, [245, 160, 128]], [110, [232, 84, 42]], [170, [140, 32, 10]]];
function heat(v) { v = Math.max(0, Math.min(170, v)); for (let i = 1; i < STOPS.length; i++) if (v <= STOPS[i][0]) { const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i], u = (v - a) / (b - a); return `rgb(${ca.map((c, k) => Math.round(c + (cb[k] - c) * u)).join(',')})`; } }

// 같은 문 앞에 나란히 놓인 것은 한 줄로 묶고, 나를 수 있는 사람 수는 대수만큼 곱한다
const grouped = [];
for (const e of E.list) {
  const k = e.sid + '|' + e.width + '|' + e.up + '|' + e.year + '|' + e.serves.map(s => `${s.dir}${s.car}-${s.door}`).join();
  const g = grouped.find(x => x.k === k);
  if (g) g.nos.push(e.no); else grouped.push({ ...e, k, nos: [e.no] });
}
const rows = grouped.map(e => {
  const si = D.stations.findIndex(s => s.id === e.sid);
  const dirs = e.serves.map(sv => {
    const m = D.m[`wd_${sv.dir}`]; let best = -1, bv = -1; const prof = [];
    for (let sl = 0; sl < NSLOT; sl++) { const ok = m.n[si][sl] >= MINN, v = ok ? near(m.cars[si][sl], sv.car) : 0; prof.push(v); if (v > bv) { bv = v; best = sl; } }
    const tot = m.tot[si][best] || 1, big = bv * m.p90[si][best] / tot;
    const tw = sv.dir === '하행' ? (D.stations[si + 1]?.name ?? '남태령') : D.stations[si - 1]?.name;
    return { ...sv, tw, slot: best, mean: Math.round(bv), big: Math.round(big), prof };
  }).sort((a, b) => b.big - a.big);
  const top = dirs[0];
  return { ...e, si, dirs, top, idx: top.big / (CAP[e.width] * e.nos.length), prof: dirs[0].prof.map((_, k) => dirs.reduce((s, d) => s + d.prof[k], 0)) };
}).sort((a, b) => b.idx - a.idx || b.top.big - a.top.big);

$('fN').textContent = E.list.length + '대'; $('fAll').textContent = E.total_line4 + '대';
$('fOld').textContent = E.list.filter(e => e.age >= 20).length + '대';
$('fTop').textContent = Math.max(...rows.map(r => r.top.big)) + '명';
$('basis').textContent = `에스컬레이터 설치현황 ${E.basis} 기준 · 설치 연도는 한국승강기안전공단 설치정보의 가장 최근 설치일 · 하차는 2026년 6~7월 평일, 무게를 재는 열차 평균`;
const LIFTS = { ok: false, list: [] };
const stopped = r => LIFTS.ok && LIFTS.list.some(o => o.si === r.si && o.type === 'ES' && o.leave && !o.ok && o.doors.some(d => r.serves.some(v => v.dir === d.dir && v.car === d.car && v.door === d.door)));
const bmax = Math.max(...rows.map(r => r.top.big));
const SORT = { idx: (a, b) => b.idx - a.idx || b.top.big - a.top.big, big: (a, b) => b.top.big - a.top.big, age: (a, b) => (b.age ?? -1) - (a.age ?? -1) || b.idx - a.idx, line: (a, b) => a.si - b.si || a.nos[0] - b.nos[0] };
let sortKey = 'idx';
const draw = () => { rows.sort(SORT[sortKey]); $('ledger').innerHTML = `<div class="lg-head"><div>순위</div><div>에스컬레이터</div><div>문 앞 · 가장 붐비는 시간</div><div>열차 한 대</div><div>많은 날</div><div>부하 지수</div><div>설치</div><div>하루 흐름 <small>06시 → 23시</small></div></div>` + rows.map((r, i) => {
  const d = r.top, other = r.dirs.slice(1);
  const link = (x) => `./#wd/${x.dir}/${hhmm(x.slot).replace(':', '')}/${r.sid}`;
  return `<div class="lg-row ${r.idx >= 1 ? 'hot' : ''}">
    <div class="rk num">${i + 1}</div>
    <div class="nm"><b>${r.station}</b> ${r.nos.join('·')}호기${stopped(r) ? '<em class="fix">보수 중</em>' : ''}<span>${r.up ? '올라감' : '내려감'} · ${r.width}형${r.nos.length > 1 ? ` ${r.nos.length}대 나란히` : ''}${r.island ? ' · 섬식' : ''}</span></div>
    <div class="at"><a href="${link(d)}">${d.tw} 방면 <b>${d.car}-${d.door}</b></a> <span class="num">${hhmm(d.slot)}</span>${other.map(o => `<span class="sub">${o.tw} 방면 ${o.car}-${o.door} · <span class="num">${hhmm(o.slot)}</span> 평균 ${o.mean}명 · 많은 날 ${o.big}명</span>`).join('')}</div>
    <div class="v num"><i class="lb">평균</i>${d.mean}명</div>
    <div class="v big num"><i class="lb">많은 날</i><i class="bar" style="width:${Math.round(d.big / bmax * 54)}px"></i>${d.big}명</div>
    <div class="v idx num"><i class="lb">지수</i>${r.idx.toFixed(1)}</div>
    <div class="yr num ${r.age >= 20 ? 'old' : ''}">${r.year ?? '–'}년<span>${r.age}년 됨</span></div>
    <div class="strip2" data-r="${i}">${r.prof.map(v => `<i style="background:${heat(v)}"></i>`).join('')}</div>
  </div>`;
}).join(''); };
draw();
document.querySelectorAll('#segSort button').forEach(b => b.onclick = () => { sortKey = b.dataset.v; document.querySelectorAll('#segSort button').forEach(x => x.classList.toggle('on', x === b)); draw(); });
// 하루 흐름 띠에 마우스를 올리면 그 시각의 문 앞 하차
const TT = document.createElement('div'); TT.className = 'tt'; document.body.appendChild(TT);
$('ledger').addEventListener('pointermove', e => { const st = e.pointerType === 'mouse' && e.target.closest('.strip2'); if (!st) { TT.style.display = 'none'; return; } const r = rows[+st.dataset.r], b = st.getBoundingClientRect(), k = Math.max(0, Math.min(NSLOT - 1, Math.floor((e.clientX - b.left) / b.width * NSLOT))); TT.innerHTML = `<b>${hhmm(k)}</b> 문 앞 ${Math.round(r.prof[k])}명`; TT.style.display = 'block'; TT.style.left = Math.min(innerWidth - TT.offsetWidth - 8, Math.max(8, e.clientX - TT.offsetWidth / 2)) + 'px'; TT.style.top = (e.clientY - TT.offsetHeight - 12) + 'px'; });
$('ledger').addEventListener('pointerleave', () => TT.style.display = 'none');
fetch('api/lifts').then(r => r.json()).then(d => { if (!d.ok) return; LIFTS.ok = true; LIFTS.list = d.list; draw(); const n = rows.filter(stopped).length; $('liftNote').textContent = n ? `지금 장부의 에스컬레이터 가운데 ${n}대가 보수 중이에요.` : '지금 장부의 에스컬레이터는 모두 움직여요.'; }).catch(() => {});
