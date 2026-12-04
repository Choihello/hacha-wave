// 하차 파도 지도 · 노선 지도 화면
const $ = id => document.getElementById(id);
// 자료를 못 받으면 빈 화면 대신 안내와 다시 받기 단추를 보여 준다
const getJSON = u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); });
let D, ALERTS;
try { [D, ALERTS] = await Promise.all([getJSON('data/map.json'), getJSON('data/alerts.json')]); }
catch (e) { document.querySelector('.explore .wrap').innerHTML = '<div class="failbox">자료를 받아 오지 못했어요. 연결을 확인하고 다시 눌러 주세요.<br><button class="btn" onclick="location.reload()">다시 받기</button></div>'; $('fAns').innerHTML = '<div class="fs">자료를 받아 오지 못했어요.</div>'; throw e; }
const ST = D.stations, NS = ST.length, S0 = D.slot0, NSLOT = D.slots;
const DIRNAME = { 하행: '사당 방면', 상행: '진접 방면' };
const MINN = 5;
// 받침에 따라 조사 고르기: J('혜화', '을', '를') → 혜화를
const J = (w, a, b) => { const c = w.charCodeAt(w.length - 1); return w + (c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 ? a : b); };
const state = { day: 'wd', dir: '하행', slot: 8, sid: 's16', from: null, playing: false, live: false };   // from = 타는 역(없으면 null)
const LIVE = { trains: [], at: null, ok: false, reason: '', timer: null };
const LIFTS = { ok: false, list: [] };   // 지금 멈춘 승강기(/api/lifts)

// 주소에 상태를 담아 둔다: #wd/하행/0800/s16
// 지금 보기일 때는 주소를 비워 둔다(다시 열면 그때의 지금이 나오게). 고른 역은 브라우저에 기억한다
function readHash() {
  const h = decodeURIComponent(location.hash.slice(1)).split('/');
  if (h.length < 4) return false;
  if (h[0] === 'wd' || h[0] === 'we') state.day = h[0];
  if (h[1] === '하행' || h[1] === '상행') state.dir = h[1];
  const t = +h[2].slice(0, 2) * 4 + Math.floor(+h[2].slice(2) / 15) - S0; if (t >= 0 && t < NSLOT) state.slot = t;
  if (ST.some(s => s.id === h[3])) state.sid = h[3];
  if (h[4] && ST.some(s => s.id === h[4])) state.from = h[4];
  return true;
}
const hhmm = sl => { const q = sl + S0; return String(q / 4 | 0).padStart(2, '0') + ':' + String(q % 4 * 15).padStart(2, '0'); };
const slotLbl = sl => `${hhmm(sl)}~${hhmm(sl + 1)}`;
function writeHash() {
  history.replaceState(null, '', state.live ? location.pathname : `#${state.day}/${state.dir}/${hhmm(state.slot).replace(':', '')}/${state.sid}${state.from ? '/' + state.from : ''}`);
  try { localStorage.setItem('hw:last', JSON.stringify({ sid: state.sid, dir: state.dir, from: state.from })); } catch (e) {}
}
function readLast() { try { const o = JSON.parse(localStorage.getItem('hw:last') || 'null'); if (!o) return; if (ST.some(s => s.id === o.sid)) state.sid = o.sid; if (o.dir === '하행' || o.dir === '상행') state.dir = o.dir; if (o.from && ST.some(s => s.id === o.from)) state.from = o.from; } catch (e) {} }

// 색: 칸마다 내리는 사람 0 → 100명
const STOPS = [[0, [239, 235, 228]], [12, [250, 221, 208]], [35, [245, 160, 128]], [65, [232, 84, 42]], [100, [140, 32, 10]]];
function heat(v) {
  v = Math.max(0, Math.min(100, v));
  for (let i = 1; i < STOPS.length; i++) if (v <= STOPS[i][0]) {
    const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i], u = (v - a) / (b - a);
    return `rgb(${ca.map((c, k) => Math.round(c + (cb[k] - c) * u)).join(',')})`;
  }
}
$('scaleBar').style.background = `linear-gradient(90deg, ${[0, 12, 35, 65, 100].map(v => `${heat(v)} ${v}%`).join(',')})`;
$('carNums').innerHTML = Array.from({ length: 10 }, (_, i) => `<span>${i + 1}</span>`).join('');
$('fStops').textContent = Math.round(D.stops / 10000) + '만';
$('fDays').textContent = D.days[2] + '일';
$('fTrains').textContent = D.trains + '편성';

const M = () => D.m[`${state.day}_${state.dir}`];
const order = () => state.dir === '하행' ? ST.map((_, i) => i) : ST.map((_, i) => NS - 1 - i);
const idxOf = sid => ST.findIndex(s => s.id === sid);
const toward = i => state.dir === '하행' ? (ST[i + 1]?.name ?? '남태령') : (ST[i - 1]?.name ?? null);
const isTerm = i => D.terminus[state.dir].includes(ST[i].name);
const isOrigin = i => i === (state.dir === '하행' ? 0 : NS - 1);   // 그 방향 열차가 출발하는 역
// 타는 역은 내릴 역보다 앞(상류)에 있어야 한다. 어긋나면 비운다
function checkFrom() { if (!state.from) return; const a = idxOf(state.from), b = idxOf(state.sid); if (a === b || (b > a ? '하행' : '상행') !== state.dir) state.from = null; }
function dirFromStations() { if (!state.from) return false; const a = idxOf(state.from), b = idxOf(state.sid); if (a === b) { state.from = null; return false; } const d = b > a ? '하행' : '상행'; if (d === state.dir) return false; state.dir = d; return true; }

// ---------- 노선 표 ----------
let rowEls = [];
function buildRows() {
  const box = $('rows'); box.innerHTML = ''; rowEls = [];
  for (const i of order()) {
    const s = ST[i], b = document.createElement('button');
    b.className = 'row'; b.dataset.i = i; b.type = 'button';
    b.innerHTML = `<div class="nm ${s.transfer.length ? 'tr' : ''}">${s.name}${s.transfer.length ? `<small>환승</small>` : ''}<em>열차</em></div><div class="cells">${'<i></i>'.repeat(10)}</div><div class="tot"><span class="num"></span><i></i></div>`;
    b.onclick = () => { state.sid = s.id; checkFrom(); stop(); render(); if (narrow()) $('detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
    box.appendChild(b); rowEls[i] = b;
  }
  $('dirHint').textContent = '· 위에서 아래로 달려요';
}
function paintRows() {
  const m = M(), sl = state.slot;
  let mx = 1; for (let i = 0; i < NS; i++) mx = Math.max(mx, m.tot[i][sl]);
  mx = Math.max(mx, 200);
  for (let i = 0; i < NS; i++) {
    const el = rowEls[i], n = m.n[i][sl], cells = el.children[1], tot = el.children[2];
    const org = isOrigin(i), low = n < MINN; cells.classList.toggle('low', low && !org);
    const c = m.cars[i][sl];
    for (let k = 0; k < 10; k++) cells.children[k].style.background = low ? '' : heat(c[k]);
    const t = m.tot[i][sl];
    tot.firstChild.textContent = org ? '출발' : low ? '–' : t; tot.lastChild.style.width = low ? '0' : Math.round(t / mx * 62) + 'px';
    tot.classList.toggle('big', !low && t >= 150);
    el.classList.toggle('sel', ST[i].id === state.sid);
    el.firstChild.classList.toggle('train', state.live && trainsAt(i).length > 0);
    el.setAttribute('aria-label', `${ST[i].name} ${org ? '출발역' : low ? '자료 적음' : `열차 한 대에 ${t}명 하차`}`);
  }
}

// ---------- 역 상세 ----------
const narrow = () => matchMedia('(max-width: 1040px)').matches;
const FN = { 계단: ['st', '계단'], 에스컬레이터: ['es', '에스컬레이터'], 엘리베이터: ['el', '엘리베이터'] };
function best3(c) { let b = 0, bs = -1; for (let a = 0; a <= 7; a++) { const s = c[a] + c[a + 1] + c[a + 2]; if (s > bs) { bs = s; b = a; } } return [b, bs]; }
function facText(list) {
  const by = {}; for (const f of list) (by[f.type] ??= []).push(`${f.car}-${f.door}`);
  const parts = Object.entries(by).map(([t, a]) => `${a.join('·')} ${t}`);
  return parts.map((p, k) => k < parts.length - 1 ? J(p, '과', '와') : p).join(' ');
}
// ---------- 어느 칸에 탈까 ----------
const nearLoad = (c, f) => (c[f.car - 2] ?? 0) * .5 + c[f.car - 1] + (c[f.car] ?? 0) * .5;
function pickCar(i) {
  const m = M(), sl = state.slot, n = m.n[i][sl];
  if (isOrigin(i)) return { big: '출발하는 역이에요', sub: `${DIRNAME[state.dir === '하행' ? '상행' : '하행']}으로 바꿔 보세요.` };
  if (n < MINN) return { big: '기록이 적은 시간이에요', sub: '다른 시간을 골라 보세요.' };
  const c = m.cars[i][sl], tot = m.tot[i][sl], [b0] = best3(c);
  if (tot < 40) return { big: '어느 칸이나 괜찮아요', sub: `이 시간에는 열차 한 대에 ${tot}명쯤 내려요.` };
  const fac = D.fac[ST[i].id]?.[state.dir]?.fac;
  const us = fac ? fac.filter(f => f.type !== '엘리베이터' && f.out !== false && !(f.type === '에스컬레이터' && stoppedAt(i, f) > 0)) : [];
  if (!us.length) {   // 계단 자료가 없는 역: 가장 덜 내리는 세 칸
    let a0 = 0, mn = 1e9; for (let a = 0; a <= 7; a++) { const v = c[a] + c[a + 1] + c[a + 2]; if (v < mn) { mn = v; a0 = a; } }
    return { big: `${a0 + 1}~${a0 + 3}번째 칸`, sub: `이 시간에 가장 덜 내리는 칸이에요. ${b0 + 1}~${b0 + 3}번째 칸 쪽이 붐벼요.` };
  }
  const calm = us.reduce((a, b) => nearLoad(c, b) < nearLoad(c, a) ? b : a), hot = us.reduce((a, b) => nearLoad(c, b) > nearLoad(c, a) ? b : a);
  const types = [...new Set(us.filter(f => f.car === calm.car && f.door === calm.door).map(f => f.type))].join('·');
  const lc = Math.round(nearLoad(c, calm)), lh = Math.round(nearLoad(c, hot));
  const big = `${calm.car}번째 칸 ${calm.door}번 문`, door = `${calm.car}-${calm.door}`;
  if (lh - lc < 15 || lc > lh * .75) return { big, door, sub: `내리면 바로 ${types} 앞이에요. 이 시간에는 계단마다 비슷하게 붐벼요.` };
  return { big, door, sub: `내리면 바로 ${types} 앞이에요. 그 근처에서 ${lc}명쯤 내려요. ${hot.car}-${hot.door} 쪽은 ${lh}명이에요.` };
}
// 엘리베이터: 몇 번 문 앞인지와 지금 멈췄는지
function elevText(i) {
  const fac = D.fac[ST[i].id]?.[state.dir]?.fac; if (!fac) return '';
  const ev = fac.filter(f => f.type === '엘리베이터'); if (!ev.length) return '';
  const part = ev.map(f => `${f.car}번째 칸 ${f.door}번 문${stoppedAt(i, f) > 0 ? '(지금 보수 중)' : ''}`).join(', ');
  return `엘리베이터는 ${part} 앞이에요.`;
}
function renderFinder() {
  const i = idxOf(state.sid), r = pickCar(i), fromName = state.from ? ST[idxOf(state.from)].name : '';
  $('fFrom').value = state.from || ''; $('fSt').value = state.sid; $('fTime').value = state.live ? 'now' : state.slot;
  const board = r.door && fromName ? ` ${fromName} 승강장에서 바닥의 <b>${r.door}</b> 앞에 서면 돼요.` : '';
  const tr = state.live && LIVE.ok && state.from ? approachText(idxOf(state.from)) : '';
  const ev = elevText(i);
  $('fAns').innerHTML = `<div class="fk">${state.live ? '지금 · ' : ''}${state.day === 'wd' ? '평일' : '주말'} ${hhmm(state.slot)} · ${fromName ? fromName + ' → ' : ''}${ST[i].name} · ${DIRNAME[state.dir]}</div><div class="fb">${r.big}</div><div class="fs">${r.sub}${board}</div>${tr ? `<div class="fe live">${tr}</div>` : ''}${ev ? `<div class="fe">${ev}</div>` : ''}`;
}
$('fSt').innerHTML = ST.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
$('fFrom').innerHTML = '<option value="">고르기</option>' + ST.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
$('fTime').innerHTML = '<option value="now">지금</option>' + Array.from({ length: NSLOT }, (_, k) => `<option value="${k}">${hhmm(k)}</option>`).join('');
// 타는 역과 내릴 역을 고르면 방향이 정해진다
const stationsChanged = () => { stop(); const ch = dirFromStations(); checkFrom(); if (ch) { syncSeg(); buildRows(); } render(); };
$('fSt').onchange = e => { state.sid = e.target.value; stationsChanged(); };
$('fFrom').onchange = e => { state.from = e.target.value || null; stationsChanged(); };
$('fTime').onchange = e => { stop(); if (e.target.value === 'now') enterLive(); else setSlot(+e.target.value); };

// ---------- 떠 있는 숫자 풍선(마우스) ----------
const TT = document.createElement('div'); TT.className = 'tt'; document.body.appendChild(TT);
function tip(e, html) { if (!html) { TT.style.display = 'none'; return; } TT.innerHTML = html; TT.style.display = 'block'; const w = TT.offsetWidth; TT.style.left = Math.min(innerWidth - w - 8, Math.max(8, e.clientX - w / 2)) + 'px'; TT.style.top = (e.clientY - TT.offsetHeight - 12) + 'px'; }
$('rows').addEventListener('pointermove', e => {
  const cell = e.pointerType === 'mouse' && e.target.closest('.cells i'); if (!cell) return tip(e);
  const row = cell.closest('.row'), i = +row.dataset.i, k = [...cell.parentNode.children].indexOf(cell), m = M();
  tip(e, isOrigin(i) || m.n[i][state.slot] < MINN ? '' : `<b>${ST[i].name}</b> ${k + 1}번째 칸 · ${Math.round(m.cars[i][state.slot][k])}명`);
});
$('rows').addEventListener('pointerleave', e => tip(e));

function renderDetail() {
  const i = idxOf(state.sid), s = ST[i], m = M(), sl = state.slot, n = m.n[i][sl];
  const el = $('detail'), tw = toward(i), key = `${s.id}_${state.dir}`, A = ALERTS[key];
  const fac = D.fac[s.id]?.[state.dir]?.fac;
  const tags = [...s.transfer.map(t => `<span class="tag t">${t}${/^\d$/.test(t) ? '호선' : '선'} 환승</span>`), isTerm(i) ? '<span class="tag o">종착 · 모두 내려요</span>' : ''].join('');
  let h = `<h2>${s.name}</h2><div class="sub">${DIRNAME[state.dir]}${tw ? ` · 다음 역 ${tw}` : ''} · ${state.day === 'wd' ? '평일' : '주말'} ${slotLbl(sl)}</div>${tags ? `<div class="tags">${tags}</div>` : ''}`;
  h += liveBox(i);
  if (isOrigin(i)) {
    h += `<div class="say calm">${DIRNAME[state.dir]} 열차가 <b>출발하는 역</b>이에요. ${DIRNAME[state.dir === '하행' ? '상행' : '하행']}으로 바꾸면 이 역에 도착하는 열차가 나와요.</div>`;
    el.innerHTML = h; return;
  } else if (n < MINN) {
    h += `<div class="say calm">이 시간에는 무게를 재는 열차가 <b>${n}대</b>만 섰어요. 다른 시간대를 골라 보세요.</div>`;
  } else {
    const c = m.cars[i][sl], tot = m.tot[i][sl], sum = c.reduce((a, b) => a + b, 0) || 1, mxc = Math.max(...c, 1);
    const [b0, bs] = best3(c), share = Math.round(bs / sum * 100), skew = share >= 40, hot = k => skew && k >= b0 && k <= b0 + 2;
    h += `<div class="kpis"><div class="${tot >= 150 ? 'hot' : ''}"><b class="num">${tot}명</b>열차 한 대 평균</div><div><b class="num">${m.p90[i][sl]}명</b>많은 날(상위 10%)</div><div><b class="num">${n}대</b>잰 열차</div></div>`;
    h += `<div class="h4">몇 번째 칸에서 내리나<small>◀ 1 = 맨 앞 칸${tw ? ` · ${tw} 쪽` : ''}</small></div>`;
    h += `<div class="carchart">${c.map((v, k) => `<div class="c ${tot >= 40 && hot(k) ? 'hot' : ''}"><div class="v num">${Math.round(v) || ''}</div><div class="b" style="height:${Math.round(v / mxc * 100)}%"></div></div>`).join('')}</div>`;
    h += `<div class="carn">${c.map((_, k) => `<span>${k + 1}</span>`).join('')}</div>`;
    if (fac) {
      const offLeft = {};   // 같은 문 앞에 여러 대가 있으면 멈춘 대수만큼만 흐리게
      const isOff = f => { if (f.out === false) return false; const k = `${f.type}${f.car}-${f.door}`; if (!(k in offLeft)) offLeft[k] = stoppedAt(i, f); if (offLeft[k] > 0) { offLeft[k]--; return true; } return false; };
      h += `<div class="facrow">${c.map((_, k) => `<div>${fac.filter(f => f.car === k + 1).map(f => { const off = isOff(f); return `<i class="fi ${FN[f.type][0]} ${f.out === false ? 'dn' : ''} ${off ? 'off' : ''}" title="${f.car}-${f.door} ${f.out === false ? '내려오는 ' : ''}${f.type}${off ? ' · 보수 중' : ''}"></i>`; }).join('')}</div>`).join('')}</div>`;
      h += `<div class="legend"><span><i class="fi st"></i> 계단</span><span><i class="fi es"></i> 에스컬레이터</span>${fac.some(f => f.out === false) ? '<span><i class="fi es dn"></i> 내려오는 에스컬레이터</span>' : ''}<span><i class="fi el"></i> 엘리베이터</span><span>그 칸 문 앞에 있어요</span>${fac.some(f => stoppedAt(i, f) > 0) ? '<span>흐린 것은 보수 중</span>' : ''}</div>`;
    }
    if (tot >= 40) {
      const usable = f => f.type !== '엘리베이터' && f.out !== false;   // 내린 사람이 탈 수 있는 것: 계단과 올라가는(나가는) 에스컬레이터
      const hotFac = fac ? fac.filter(f => f.car >= b0 + 1 && f.car <= b0 + 3 && usable(f)) : [];
      let say = skew ? `내리는 사람의 <b>${share}%</b>가 <b>${b0 + 1}~${b0 + 3}번째 칸</b>에서 나와요.` : `칸마다 비슷하게 내려요. 가장 많은 ${b0 + 1}~${b0 + 3}번째 칸이 <b>${share}%</b>예요.`;
      if (skew && hotFac.length) say += ` 그 앞 ${J(facText(hotFac), '이', '가')} 가장 붐벼요.`;
      if (fac) {
        // 덜 붐비는 계단: 같은 승강장에서 하차가 가장 적게 지나가는 계단·에스컬레이터
        const others = fac.filter(f => usable(f) && !(f.car >= b0 + 1 && f.car <= b0 + 3) && !(f.type === '에스컬레이터' && stoppedAt(i, f) > 0));
        if (others.length && skew) {
          const load = f => (c[f.car - 2] ?? 0) * .5 + c[f.car - 1] + (c[f.car] ?? 0) * .5;
          const calm = others.reduce((a, b) => load(b) < load(a) ? b : a);
          const types = [...new Set(others.filter(f => f.car === calm.car && f.door === calm.door).map(f => f.type))].join('·');
          say += ` 출구가 같은 방향이라면 <b>${calm.car}-${calm.door} ${types}</b> 쪽이 한산해요.`;
        }
      }
      h += `<div class="say ${skew ? '' : 'calm'}">${say}</div>`;
    } else h += `<div class="say calm">이 시간에는 내리는 사람이 적어요. 열차 한 대에 <b>${tot}명</b>쯤이에요.</div>`;
    if (!isTerm(i) && m.on[i][sl] > Math.max(20, tot * .5)) h += `<p class="note">이 시간 이 역은 타는 사람이 더 많아요(한 대에 약 ${m.on[i][sl]}명). 타고 내리는 사람이 섞이면 내린 사람을 실제보다 적게 잡아요.</p>`;
  }
  h += liftBox(i);
  // 하루 흐름
  const T = m.tot[i], P = m.p90[i], N = m.n[i], ymx = Math.max(60, ...P.map((v, k) => N[k] >= MINN ? v : 0));
  const X = k => (k + .5) / NSLOT * 400, Y = v => 80 - v / ymx * 72;
  const pts = arr => arr.map((v, k) => `${X(k).toFixed(1)},${Y(N[k] >= MINN ? v : 0).toFixed(1)}`).join(' ');
  h += `<div class="h4">하루 흐름<small>굵은 선 평균 · 옅은 선 많은 날</small></div>
  <svg class="spark" id="spark" viewBox="0 0 400 84" preserveAspectRatio="none" role="img" aria-label="시간대별 하차"><polygon points="0,80 ${pts(T)} 400,80" fill="#17264A" opacity=".12"/><polyline points="${pts(P)}" fill="none" stroke="#E8542A" stroke-width="1.2" opacity=".55" vector-effect="non-scaling-stroke"/><polyline points="${pts(T)}" fill="none" stroke="#17264A" stroke-width="2" vector-effect="non-scaling-stroke"/><line x1="${X(sl)}" x2="${X(sl)}" y1="0" y2="80" stroke="#E8542A" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
  <div class="sparkx"><span>06시</span><span>10시</span><span>14시</span><span>18시</span><span>23시</span></div>`;
  if (A && state.day === 'wd') {
    const lead = Math.round(A.lead_med / 60);
    h += `<div class="alertbox"><div class="k">큰 파도 미리 알기 · 평일 ${String(A.peak[0]).padStart(2, '0')}~${String(A.peak[1] + 1).padStart(2, '0')}시</div>열차가 세 역 앞 ${J(A.up3, '을', '를')} 떠날 때 무게를 보면 약 ${lead}분 뒤 몇 명이 내릴지 알 수 있어요. 7월에는 ${A.thr_big}명 넘게 내린 큰 파도 <b>${A.big}번 가운데 ${A.tp}번</b>을 미리 알렸어요. 알림 ${A.alerts}번 가운데 ${A.fp}번은 빗나갔어요.</div>`;
  }
  if (D.replay[key]) h += `<a class="btn orange" href="replay.html?st=${s.id}&dir=${encodeURIComponent(state.dir)}">승강장에서 재생해 보기 →</a>`;
  else if (!fac) h += `<p class="note">서울교통공사 구간 밖 역이라 계단 위치 자료가 없어요.</p>`;
  el.innerHTML = h;
  const sp = $('spark'), spSlot = ev => { const r = sp.getBoundingClientRect(); return Math.max(0, Math.min(NSLOT - 1, Math.floor((ev.clientX - r.left) / r.width * NSLOT))); };
  sp.onclick = ev => setSlot(spSlot(ev));
  sp.onpointermove = ev => { if (ev.pointerType !== 'mouse') return; const k = spSlot(ev); tip(ev, N[k] >= MINN ? `<b>${slotLbl(k)}</b> 평균 ${T[k]}명 · 많은 날 ${P[k]}명` : `<b>${slotLbl(k)}</b> 기록 적음`); };
  sp.onpointerleave = ev => tip(ev);
}

// ---------- 이 시간에 큰 역 ----------
function renderTop() {
  const sl = state.slot, list = [];
  for (const d of D.dirs) { const m = D.m[`${state.day}_${d}`]; for (let i = 0; i < NS; i++) if (m.n[i][sl] >= MINN) list.push({ i, d, v: m.tot[i][sl], c: m.cars[i][sl] }); }
  list.sort((a, b) => b.v - a.v);
  $('twDesc').textContent = `${state.day === 'wd' ? '평일' : '주말'} ${slotLbl(sl)} · 열차 한 대 기준 · 두 방향 모두`;
  $('topwaves').innerHTML = list.slice(0, 5).map((o, r) => { const [b0] = best3(o.c); return `<button class="card tw" data-i="${o.i}" data-d="${o.d}"><div class="r">${r + 1} · ${DIRNAME[o.d]}</div><div class="s">${ST[o.i].name}</div><div class="v num">${o.v}<small>명 · ${b0 + 1}~${b0 + 3}번째 칸</small></div></button>`; }).join('');
  document.querySelectorAll('.tw').forEach(b => b.onclick = () => { stop(); const ch = state.dir !== b.dataset.d; state.dir = b.dataset.d; state.sid = ST[+b.dataset.i].id; checkFrom(); if (ch) { syncSeg(); buildRows(); } render(); $('line').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
}

// ---------- 지금 멈춘 승강기 ----------
const LT = { ES: '에스컬레이터', EV: '엘리베이터', WL: '휠체어 리프트', MW: '무빙워크' };
const flr = f => f === null ? '' : f < 0 ? (f === -1.5 ? '지하 중층' : `지하 ${-f}층`) : `${f}층`;
// 이 방향 열차에서 내린 사람이 쓰는 것 가운데 멈춘 대수: 승강장에서 나가는 에스컬레이터와 엘리베이터만 센다
function stoppedAt(i, f) {
  if (!LIFTS.ok || f.type === '계단') return 0;
  const t = f.type === '에스컬레이터' ? 'ES' : 'EV';
  return LIFTS.list.filter(o => o.si === i && o.type === t && !o.ok && (t === 'EV' || o.leave) && o.doors.some(d => d.dir === state.dir && d.car === f.car && d.door === f.door)).length;
}
function liftBox(i) {
  if (!LIFTS.ok) return '';
  const all = LIFTS.list.filter(o => o.si === i); if (!all.length) return '';
  const off = all.filter(o => !o.ok);
  if (!off.length) return `<p class="note liftok">지금 이 역 승강기 ${all.length}대는 모두 움직여요.</p>`;
  const line = o => {
    const d = o.doors.find(x => x.dir === state.dir) || o.doors[0];
    const where = d ? `${d.dir === state.dir ? '' : DIRNAME[d.dir] + ' '}${d.car}-${d.door} 문 앞` : o.pos.replace(/\s*측$/, '');
    const way = o.type === 'ES' && o.leave !== null ? (o.leave ? ' · 승강장에서 나가는 쪽' : ' · 승강장으로 들어오는 쪽') : '';
    return `<li><b>${LT[o.type] || o.type}</b> ${where}<span>${flr(o.sec[0])} → ${flr(o.sec[1])}${way}</span></li>`;
  };
  return `<div class="liftbox"><div class="k">지금 보수 중인 승강기 ${off.length}대</div><ul>${off.map(line).join('')}</ul></div>`;
}
fetch('api/lifts').then(r => r.json()).then(d => { if (d.ok) { LIFTS.ok = true; LIFTS.list = d.list; renderDetail(); renderFinder(); } }).catch(() => {});

// ---------- 지금 보기: 실시간 열차 위치(/api/trains) + 이 시간대 평균 ----------
const trainsAt = i => LIVE.trains.filter(t => t.dir === state.dir && t.si === i && reaches(t, i));
// 진접 방면 열차 가운데 당고개까지만 가는 것은 그 위 세 역에 오지 않는다
function reaches(t, i) { return !(t.dir === '상행' && t.to === '당고개' && i < 3); }
// 공휴일(2027년까지): 주말 기록으로 본다
const HOLI = new Set(['2026-12-25', '2027-01-01', '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-03-01', '2027-05-05', '2027-05-13', '2027-06-06', '2027-08-15', '2027-08-16', '2027-09-14', '2027-09-15', '2027-09-16', '2027-10-03', '2027-10-04', '2027-10-09', '2027-10-11', '2027-12-25', '2027-12-27']);
function kstNow() { const d = new Date(Date.now() + 9 * 3600e3), dow = d.getUTCDay(), h = d.getUTCHours(), m = d.getUTCMinutes(), holi = HOLI.has(d.toISOString().slice(0, 10)); return { dow, h, m, holi, off: dow === 0 || dow === 6 || holi, slot: Math.max(0, Math.min(NSLOT - 1, h * 4 + (m / 15 | 0) - S0)), out: h * 4 + (m / 15 | 0) < S0 || h * 4 + (m / 15 | 0) >= S0 + NSLOT }; }
function toNow() { const k = kstNow(); state.day = k.off ? 'we' : 'wd'; state.slot = k.slot; LIVE.out = k.out; LIVE.holi = k.holi; LIVE.hm = String(k.h).padStart(2, '0') + ':' + String(k.m).padStart(2, '0'); }
// 이 역에 서 있거나 들어오는 열차, 없으면 가장 가까운 앞쪽(상류) 열차부터
function approaching(i) { const fwd = state.dir === '하행' ? 1 : -1; return LIVE.trains.filter(t => t.dir === state.dir && reaches(t, i) && ((i - t.si) * fwd > 0 || (t.si === i && t.st !== 2))).sort((a, b) => (i - a.si) * fwd - (i - b.si) * fwd); }
// 타는 역 기준 한 줄: "혜화에는 열차가 2역 앞 성신여대입구에 있어요"
function approachText(i) {
  const fwd = state.dir === '하행' ? 1 : -1, c = approaching(i), nm = ST[i].name; if (!c.length) return `${J(nm, '으로', '로')} 오는 열차가 아직 이 구간에 없어요.`;
  const t = c[0], gap = (i - t.si) * fwd;
  return gap === 0 ? `${nm}에 열차가 ${t.st === 1 ? '서 있어요' : '들어오고 있어요'}.` : `${nm}에 올 열차가 <b>${gap}역 앞 ${ST[t.si].name}</b>에 있어요.`;
}
function liveBox(i) {
  if (!state.live || !LIVE.ok || isOrigin(i)) return '';
  const fwd = state.dir === '하행' ? 1 : -1;
  const cand = approaching(i);
  if (!cand.length) return `<div class="livebox"><div class="k">지금 들어오는 열차</div>이 방향 열차가 아직 이 구간에 들어오지 않았어요.</div>`;
  const t = cand[0], gap = (i - t.si) * fwd, m = M(), sl = state.slot, ok = m.n[i][sl] >= MINN;
  const where = gap === 0 ? (t.st === 1 ? '<b>지금 이 역에 서 있어요.</b>' : '<b>지금 들어오고 있어요.</b>') : (t.st === 2 ? `<b>${gap}역 앞 ${J(ST[t.si].name, '을', '를')}</b> 떠났어요.` : `<b>${gap}역 앞 ${ST[t.si].name}</b>에 ${t.st === 1 ? '서 있어요' : '들어가고 있어요'}.`);
  let stat = '';
  if (ok && m.tot[i][sl] >= 40) { const c = m.cars[i][sl], [b0] = best3(c); stat = ` 이 시간대 평균이면 <b>${m.tot[i][sl]}명</b>이 내리고 ${b0 + 1}~${b0 + 3}번째 칸 쪽이 붐벼요.`; }
  else if (ok) stat = ` 이 시간대에는 평균 ${m.tot[i][sl]}명쯤 내려요.`;
  const nx = cand[1] ? ` 그다음 열차는 ${(i - cand[1].si) * fwd}역 앞 ${ST[cand[1].si].name}에 있어요.` : '';
  return `<div class="livebox"><div class="k">지금 들어오는 열차 · ${t.to}행${t.last ? ' 막차' : ''}</div>${where}${stat}${nx}<small>열차 위치는 실시간, 사람 수는 6~7월 같은 시간대 평균이에요.</small></div>`;
}
function liveMsg() {
  const el = $('liveMsg'); el.hidden = !state.live; if (!state.live) return;
  if (!LIVE.at && !LIVE.reason) { el.textContent = '열차 위치를 받아 오는 중이에요.'; return; }
  if (!LIVE.ok) { el.textContent = LIVE.reason === 'no-key' || LIVE.reason === 'fetch-failed' || LIVE.reason === 'net' ? '열차 위치를 받아 오지 못했어요. 이 시간대 평균만 보여요.' : '오늘 열차 위치를 받을 수 있는 횟수를 다 썼어요. 이 시간대 평균만 보여요.'; return; }
  if (!LIVE.trains.length) { el.textContent = `지금(${LIVE.hm})은 이 구간에 달리는 열차가 없어요.${LIVE.out ? ` 아래는 ${hhmm(state.slot)} 기록이에요.` : ''}`; return; }
  const n = LIVE.trains.filter(t => t.dir === state.dir).length;
  el.innerHTML = `<b>${LIVE.at.slice(11, 16)} 기준</b> · ${DIRNAME[state.dir]} 열차 ${n}대 · 주황 점이 열차 위치예요${LIVE.holi ? ' · 공휴일이라 주말 기록이에요' : ''}${LIVE.out ? ` · 사람 수는 06~23시 기록만 있어 ${hhmm(state.slot)} 것을 보여요` : ''}`;
}
async function pullLive() {
  try { const d = await fetch('api/trains', { cache: 'no-store' }).then(r => r.json()); LIVE.ok = !!d.ok; LIVE.reason = d.reason || ''; LIVE.trains = d.trains || []; LIVE.at = d.at || LIVE.at || ''; }
  catch (e) { LIVE.ok = false; LIVE.reason = 'net'; LIVE.trains = []; }
  if (state.live) { toNow(); syncSeg(); render(); }
}
function enterLive() {
  stop(); state.live = true; $('bLive').classList.add('on'); $('bLive').setAttribute('aria-pressed', 'true');
  toNow(); syncSeg(); render(); pullLive(); clearInterval(LIVE.timer); LIVE.timer = setInterval(() => { if (!document.hidden) pullLive(); }, 60000);
}
function leaveLive() { if (!state.live) return; state.live = false; clearInterval(LIVE.timer); $('bLive').classList.remove('on'); $('bLive').setAttribute('aria-pressed', 'false'); liveMsg(); }
$('bLive').onclick = () => { if (state.live) { leaveLive(); render(); } else enterLive(); };

// ---------- 조작 ----------
function render() {
  $('nowLbl').textContent = slotLbl(state.slot); $('slot').value = state.slot;
  paintRows(); renderDetail(); renderFinder(); renderTop(); writeHash(); liveMsg();
}
function setSlot(v) { leaveLive(); state.slot = Math.max(0, Math.min(NSLOT - 1, v)); render(); }
function syncSeg() {
  document.querySelectorAll('#segDay button').forEach(b => b.classList.toggle('on', b.dataset.v === state.day));
  document.querySelectorAll('#segDir button').forEach(b => b.classList.toggle('on', b.dataset.v === state.dir));
}
let timer = null;
function stop() { state.playing = false; clearInterval(timer); $('bPlay').textContent = '▶'; }
function play() { leaveLive(); paintRows(); state.playing = true; $('bPlay').textContent = '❚❚'; timer = setInterval(() => { state.slot = (state.slot + 1) % NSLOT; $('nowLbl').textContent = slotLbl(state.slot); $('slot').value = state.slot; paintRows(); renderDetail(); renderFinder(); }, 650); }
$('bPlay').onclick = () => state.playing ? (stop(), render()) : play();
$('bPrev').onclick = () => { stop(); setSlot(state.slot - 1); };
$('bNext').onclick = () => { stop(); setSlot(state.slot + 1); };
$('slot').max = NSLOT - 1;
$('slot').oninput = e => { stop(); setSlot(+e.target.value); };
document.querySelectorAll('#segDay button').forEach(b => b.onclick = () => { leaveLive(); state.day = b.dataset.v; syncSeg(); render(); });
document.querySelectorAll('#segDir button').forEach(b => b.onclick = () => { state.dir = b.dataset.v; checkFrom(); syncSeg(); buildRows(); render(); });

// ---------- 키보드: ← → 시간, ↑ ↓ 역(노선 표 안에서), 스페이스 재생 ----------
addEventListener('keydown', e => {
  const t = e.target; if (e.metaKey || e.ctrlKey || e.altKey || t.matches('input, select, textarea')) return;
  const inRows = !!t.closest('#rows');
  if (e.key === 'ArrowLeft') { stop(); setSlot(state.slot - 1); }
  else if (e.key === 'ArrowRight') { stop(); setSlot(state.slot + 1); }
  else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && inRows) {
    const o = order(), q = Math.max(0, Math.min(NS - 1, o.indexOf(idxOf(state.sid)) + (e.key === 'ArrowDown' ? 1 : -1)));
    state.sid = ST[o[q]].id; checkFrom(); stop(); render(); rowEls[o[q]].focus(); rowEls[o[q]].scrollIntoView({ block: 'nearest' });
  }
  else if (e.key === ' ' && (t === document.body || inRows)) { state.playing ? (stop(), render()) : play(); }
  else return;
  e.preventDefault();
});

// 주소에 시간이 들어 있으면 그대로, 없으면 기억해 둔 역과 지금 시간으로 연다
const hadHash = readHash(); if (!hadHash) readLast();
checkFrom(); syncSeg(); buildRows(); render();
if (!hadHash || new URLSearchParams(location.search).get('live')) enterLive();
