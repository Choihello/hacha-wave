// 하차 파도 지도 · 승강장 재생. 공개 데이터에 남은 하루를 시각 t만으로 다시 그린다.
import * as THREE from '../vendor/three.module.min.js';
const $ = id => document.getElementById(id);
const P = new URLSearchParams(location.search);
const sec = s => { const [h, m, x] = s.split(':').map(Number); return h * 3600 + m * 60 + (x || 0); };
const fmt = t => { t = Math.max(0, Math.round(t)); return [t / 3600 | 0, (t % 3600) / 60 | 0, t % 60].map(v => String(v).padStart(2, '0')).join(':'); };
const hm = t => fmt(t).slice(0, 5);
const mmss = t => { t = Math.max(0, Math.round(t)); return `${t / 60 | 0}분 ${String(t % 60).padStart(2, '0')}초`; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = x => x < 0 ? 0 : x > 1 ? 1 : 1 - Math.pow(1 - x, 3);
const easeIn = x => x < 0 ? 0 : x > 1 ? 1 : x * x * x;
const pad2 = n => String(n).padStart(2, '0');

// ---------- 무엇을 틀지 ----------
const fail = e => { document.querySelector('.rmain').innerHTML = '<div class="failbox">자료를 받아 오지 못했어요. 연결을 확인하고 다시 눌러 주세요.<br><button class="btn" onclick="location.reload()">다시 받기</button></div>'; throw e; };
const MAP = await fetch('data/map.json').then(r => r.json()).catch(fail);
const keys = Object.keys(MAP.replay);
let key = `${P.get('st')}_${P.get('dir')}`; if (!MAP.replay[key]) key = keys.includes('s16_하행') ? 's16_하행' : keys[0];
const R = await fetch(`data/replay/${encodeURIComponent(key)}.json`).then(r => r.json()).catch(fail);
const MD = R.model, ON = MD.on;
const si = MAP.stations.findIndex(s => s.id === key.split('_')[0]);
const WK = '일월화수목금토';
const dayInfo = R.days.map((d, i) => { const dt = new Date(d + 'T00:00:00'); return { d, i, wd: dt.getDay() >= 1 && dt.getDay() <= 5, lbl: `${dt.getMonth() + 1}월 ${dt.getDate()}일 (${WK[dt.getDay()]})`, month: dt.getMonth() + 1 }; });
const hasDay = new Set(R.ev.map(e => e[0]));
function pickDay() {
  let best = null, bs = -1;
  for (const o of dayInfo) { if (o.month !== 7 || !o.wd || !hasDay.has(o.i)) continue; const s = R.dsum[o.d]; const sc = s ? s[0] + (s[1] > 0 ? .5 : 0) : 0; if (sc > bs) { bs = sc; best = o; } }
  return best || dayInfo.find(o => hasDay.has(o.i));
}
const DAY = dayInfo.find(o => o.d === P.get('day') && hasDay.has(o.i)) || pickDay();
const WIN = clamp(Number(P.get('win') ?? MD.peak[0]) || MD.peak[0], 6, 21);
const T0 = WIN * 3600, T1 = (WIN + 2) * 3600;
const go = o => { const q = new URLSearchParams({ st: key.split('_')[0], dir: key.split('_')[1], day: DAY.d, win: WIN, ...o }); location.search = q.toString(); };

$('selSt').innerHTML = keys.map(k => { const [sid, d] = k.split('_'), i = MAP.stations.findIndex(s => s.id === sid); const tw = MAP.fac[sid][d].toward; return `<option value="${k}" ${k === key ? 'selected' : ''}>${MAP.stations[i].name} → ${tw} 방면</option>`; }).join('');
$('selSt').onchange = e => { const [st, dir] = e.target.value.split('_'); location.search = new URLSearchParams({ st, dir }).toString(); };
$('selDay').innerHTML = dayInfo.filter(o => hasDay.has(o.i)).map(o => { const s = R.dsum[o.d]; return `<option value="${o.d}" ${o.d === DAY.d ? 'selected' : ''}>${o.lbl}${o.wd ? '' : ' 주말'}${ON && o.wd && s && s[1] ? ` · 큰 파도 ${s[1]}번` : ''}</option>`; }).join('');
$('selDay').onchange = e => go({ day: e.target.value });
$('selWin').innerHTML = Array.from({ length: 16 }, (_, k) => k + 6).map(h => `<option value="${h}" ${h === WIN ? 'selected' : ''}>${pad2(h)}~${pad2(h + 2)}시${h === MD.peak[0] ? ' · 가장 붐빔' : ''}</option>`).join('');
$('selWin').onchange = e => go({ win: e.target.value });

const EV = R.ev.filter(e => e[0] === DAY.i && e[1] >= T0 - 60 && e[1] < T1).map(e => {
  const pred = e[4], total = e[3];
  return { ts: e[1], train: e[2], total, pred, lead_s: e[5], cars: e.slice(6), avail: e[5] ? e[1] - e[5] : null,
    alert: ON && pred !== null && pred > MD.thr_alert, big: ON && total > MD.thr_big };
});
let speed = Number(P.get('speed') || 20), now = T0, playing = true;
const first = EV.find(e => e.ts >= T0); if (first) now = Math.max(T0, first.ts - 45);   // 빈 승강장을 오래 보여 주지 않게 첫 열차 직전부터

// 승강장을 세 묶음으로: 앞쪽(1~3) · 가운데(4~7) · 뒤쪽(8~10)
const FACS = R.facilities;
const G = [{ name: '앞쪽', cars: [1, 2, 3] }, { name: '가운데', cars: [4, 5, 6, 7] }, { name: '뒤쪽', cars: [8, 9, 10] }].map(g => {
  const f = FACS.filter(x => g.cars.includes(x.car));
  return { ...g, idx: g.cars.map(c => c - 1), walk: f.some(x => x.type !== '엘리베이터' && x.out !== false), fac: f.filter(x => x.out !== false).map(x => `${x.car}-${x.door} ${x.type}`).join(' · ') || '나가는 계단 없음' };
});
const dkey = `${DAY.wd ? 'wd' : 'we'}_${R.dir}`, MC = MAP.m[dkey].cars[si];
const statAt = t => MC[clamp(Math.floor(t / 900) - MAP.slot0, 0, MAP.slots - 1)];
const winStat = Array.from({ length: 10 }, (_, k) => { let s = 0; for (let q = WIN * 4; q < WIN * 4 + 8; q++) s += MC[clamp(q - MAP.slot0, 0, MAP.slots - 1)][k]; return s; });
const gsum = (arr, g) => g.idx.reduce((a, k) => a + arr[k], 0);
const HOT = G.reduce((b, g, i) => gsum(winStat, g) > gsum(winStat, G[b]) ? i : b, 0);

// ---------- 고정 글자 ----------
const stName = R.station;
document.title = `${stName} 승강장 재생 · 하차 파도 지도`;
$('scTitle').textContent = `${stName} 승강장`;
$('dirPill').textContent = `◀ 열차 진행 방향 · ${R.toward}`;
$('cTitle').textContent = `${stName}에서 내릴 때`;
$('cK').textContent = `내릴 때 붐비는 칸 · 1 = 맨 앞 칸(${R.toward} 쪽)`;
$('thHot').textContent = `${G[HOT].name} 칸`;
$('strip').innerHTML = '<div></div>'.repeat(10);
$('stripN').innerHTML = Array.from({ length: 10 }, (_, i) => `<span>${i + 1}</span>`).join('');
$('groups').innerHTML = G.map((g, i) => `<div class="grp"><div class="n">${g.name} · ${g.cars[0]}~${g.cars[g.cars.length - 1]}번째 칸<span>${g.fac}</span></div><div class="gauge"><div id="g${i}"></div></div><div class="v"><b class="num" id="gv${i}">0</b><span id="gs${i}">명</span></div></div>`).join('');
const lead = ON ? Math.round(MD.lead_med / 60) : null;
$('upcTitle').innerHTML = ON ? `들어오는 열차 <small>세 역 앞 ${MD.up3} 출발 무게로 예상</small>` : '들어오는 열차';
$('basis').innerHTML = ON
  ? `<b>7월 평일 ${pad2(MD.peak[0])}~${pad2(MD.peak[1] + 1)}시 열차 ${MD.n}대로 확인</b><br>${MD.thr_big}명 넘게 내린 큰 파도 ${MD.big}번 가운데 ${MD.tp}번을 미리 알렸어요. 알림 ${MD.alerts}번 가운데 ${MD.fp}번은 빗나갔어요.<br>예상은 열차 한 대에 평균 ${MD.mae_pred}명씩 어긋났어요(늘 평균으로 찍으면 ${MD.mae_base}명).`
  : MD.peak_mean < 100 ? `내리는 사람이 적은 곳이라 큰 파도 알림이 없어요.` : `앞 구간 기록이 모자라 큰 파도 알림이 없어요.`;
$('rnote').innerHTML = `${DAY.lbl} ${pad2(WIN)}~${pad2(WIN + 2)}시에 무게를 재는 열차가 ${EV.length}대 들어왔어요. 사람 수는 정차 앞뒤로 줄어든 칸 무게로 추정했어요.${MAP.terminus[R.dir].includes(R.station) ? ' 종착역이라 타고 있던 사람이 모두 내려요.' : ''}${DAY.wd ? '' : ' 알림 기준은 평일 기록으로 정한 값이에요.'}${DAY.month === 6 ? ' 예상식은 6월 기록으로 맞췄어요. 예상이 얼마나 맞는지는 7월 날짜에서 보여요.' : ''}`;

const tlEl = $('tl'), tx = t => (t - T0) / (T1 - T0) * 100;
$('tlTicks').innerHTML = EV.filter(e => e.ts >= T0).map(e => `<div class="tick ${e.big ? 'big' : ''}" style="left:${tx(e.ts)}%"></div>`).join('') +
  [0, .5, 1, 1.5, 2].map(h => `<div class="hrs" style="left:${h * 50}%">${pad2(WIN + (h | 0))}:${h % 1 ? '30' : '00'}</div>`).join('');
let dragTL = false;
const tlSet = ev => { const r = tlEl.getBoundingClientRect(); now = T0 + clamp((ev.clientX - r.left) / r.width, 0, 1) * (T1 - T0); };
tlEl.addEventListener('pointerdown', e => { dragTL = true; try { tlEl.setPointerCapture(e.pointerId); } catch (err) {} tlSet(e); });
tlEl.addEventListener('pointermove', e => { if (dragTL) tlSet(e); });
tlEl.addEventListener('pointerup', () => dragTL = false);

// ---------- 화면 크기에 맞추기 ----------
const W3 = 1012, H3 = 588;
let SC = 1;
// 좁은 화면에서는 그림을 세로에 맞춰 키우고 양옆을 잘라 낸다
function fit() { const sc = $('scene'), w = sc.clientWidth, h = sc.clientHeight; SC = Math.max(w / W3, h / H3); const el = $('sceneIn'); el.style.transform = `scale(${SC})`; el.style.left = (w - W3 * SC) / 2 + 'px'; el.style.top = (h - H3 * SC) / 2 + 'px'; }
addEventListener('resize', fit); fit();

// ---------- 3D 장면 ----------
const canvas = $('gl');
let renderer = null;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true }); renderer.setClearColor(0x000000, 0); }
catch (err) { $('nogl').style.display = 'grid'; }
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(34, W3 / H3, 1, 3000);
if (renderer) { renderer.setPixelRatio(Math.max(1, Math.min(devicePixelRatio * 1.5, 2))); renderer.setSize(W3, H3, false); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d0c4, 1.7));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(-60, 120, 90); sun.castShadow = true;
sun.shadow.mapSize.set(4096, 1024);
Object.assign(sun.shadow.camera, { left: -130, right: 130, top: 40, bottom: -40, near: 1, far: 400 });
scene.add(sun);
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .85, metalness: 0, ...o });
const box = (w, h, d, mat, x, y, z, cast = true) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; scene.add(m); return m; };
// 좌표: x = 승강장 길이(맨 앞 1번 칸이 -x 쪽), z = 0 승강장 끝선 → +z 벽, y = 위. 단위 m
const CAR = 20, X0 = -100;
const carX = c => X0 + (c - 0.5) * CAR;
const doorX = (c, d) => X0 + (c - 1) * CAR + (d - 0.5) * (CAR / 4);
box(240, 0.8, 12.5, M(0xEDE7DD), 0, -0.4, 6.25, false);
box(240, 0.06, 0.45, M(0xF2C94C), 0, 0.03, 0.9, false);
box(240, 3.2, 0.4, M(0xE4DED3), 0, 1.6, 12.6);
box(260, 0.6, 7, M(0x8E8A84), 0, -1.6, -3.6, false);
for (const zz of [-1.2, -2.7]) box(260, 0.18, 0.18, M(0x6B6862, { metalness: .4 }), 0, -1.2, zz, false);
const psdMat = new THREE.MeshStandardMaterial({ color: 0xBFD9E8, transparent: true, opacity: .35, roughness: .2 });
const psdFrame = M(0x9AA6B5, { metalness: .3 });
for (let c = 1; c <= 10; c++) for (let d = 0; d <= 4; d++) {
  const xa = d === 0 ? X0 + (c - 1) * CAR : doorX(c, d) + 1.0, xb = d === 4 ? X0 + c * CAR : doorX(c, d + 1) - 1.0;
  if (xb - xa < 0.3) continue;
  box(xb - xa, 2.0, 0.08, psdMat, (xa + xb) / 2, 1.0, 0.15, false);
  box(xb - xa, 0.25, 0.14, psdFrame, (xa + xb) / 2, 2.1, 0.15, false);
}
const train = new THREE.Group(); scene.add(train);
const bodyMat = M(0xF7F8FA, { roughness: .5 }), stripeMat = M(0x00A5DE, { roughness: .5 }), winMat = M(0x2B3446, { roughness: .3 }), roofMat = M(0xC9CFD8);
const doorMats = [];
for (let c = 1; c <= 10; c++) {
  const g = new THREE.Group(); g.position.x = carX(c); train.add(g);
  const add = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  add(CAR - 0.6, 3.2, 3.1, bodyMat, 0, 1.6, -1.95);
  add(CAR - 0.6, 0.35, 3.12, stripeMat, 0, 0.9, -1.95);
  add(CAR - 0.6, 0.9, 3.14, winMat, 0, 2.15, -1.95);
  add(CAR - 1.2, 0.3, 2.8, roofMat, 0, 3.35, -1.95);
  for (let d = 1; d <= 4; d++) { const dm = M(0xD9DEE6, { emissive: 0x000000 }); doorMats.push(dm); add(1.4, 2.5, 0.06, dm, doorX(c, d) - carX(c), 1.35, -0.38); }
}
// 계단·에스컬레이터·엘리베이터(빠른하차 정보의 칸-문 위치)
const facCol = { '계단': 0x17264A, '에스컬레이터': 0x2E8B57, '엘리베이터': 0x7A5195 };
const usedDoor = {};
const FAC = FACS.map(f => {
  const dk = `${f.car}-${f.door}`; const k = usedDoor[dk] = (usedDoor[dk] || 0) + 1;
  const x = doorX(f.car, f.door) + (k === 2 ? 3.4 : 0), z0 = 6.4;
  const o = { ...f, x, z0, rate: f.type === '계단' ? 1.25 : f.type === '에스컬레이터' ? 0.42 : 0.12, cols: f.type === '계단' ? 4 : 2 };
  if (f.type === '엘리베이터') {
    box(2.6, 2.8, 2.6, new THREE.MeshStandardMaterial({ color: 0x7A5195, transparent: true, opacity: .55, roughness: .2 }), x, 1.4, z0 + 1.6);
  } else {
    const w = f.type === '계단' ? 3.0 : 1.6;
    box(w + 0.5, 0.1, 5.2, M(0x3A3F4A), x, 0.02, z0 + 2.6, false);
    const sm = M(f.out === false ? 0xA9C9B6 : facCol[f.type]);   // 내려오는 에스컬레이터는 옅게
    for (let i = 0; i < 7; i++) box(w, 0.25, 0.7, sm, x, -0.1 - i * 0.32, z0 + 0.4 + i * 0.68, false);
    for (const sx of [-1, 1]) box(0.12, 0.9, 5.2, M(0xB8C0CC, { metalness: .4 }), x + sx * (w / 2 + 0.2), 0.45, z0 + 2.6);
  }
  const ring = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0xE8542A, transparent: true, opacity: 0, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.05, z0 - 1.4); scene.add(ring); o.ring = ring;
  return o;
});
// 사람(점 1개 = 3명): 경로는 시각만으로 정해 둔다
const PER = 3, MAXP = 1800;
const people = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.42, 1.1, 4, 8), new THREE.MeshStandardMaterial({ roughness: .6 }), MAXP);
people.castShadow = true; people.count = 0; scene.add(people);
const colN = new THREE.Color(0x17264A), colB = new THREE.Color(0xE8542A), colS = new THREE.Color(0x6E7B92);
let seed = 7; const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const WALK = 1.25, DOOR_OPEN = 2, DWELL = 40;
for (const e of EV) {
  e.pp = [];
  for (let k = 0; k < 10; k++) {
    const n = Math.round(e.cars[k] / PER);
    for (let j = 0; j < n; j++) {
      const d = 1 + (j % 4), dx = doorX(k + 1, d) + (rnd() - .5) * 0.8;
      const cand = FAC.map((f, i) => ({ i, dist: Math.abs(f.x - dx) + (f.type === '엘리베이터' ? 12 : 0) + (f.type === '에스컬레이터' ? -1.5 : 0) })).filter(c => FAC[c.i].out !== false).sort((a, b) => a.dist - b.dist);   // 내려오는 에스컬레이터로는 못 나간다
      const fi = (rnd() < 0.12 && cand[1]) ? cand[1].i : cand[0].i;
      const t0 = e.ts + DOOR_OPEN + Math.floor(j / 4) * 1.1 + rnd() * 0.6;
      const f = FAC[fi], dist = Math.hypot(f.x - dx, f.z0 - 1.5);
      e.pp.push({ k, x0: dx, z0: 0.55, t0, fi, ta: t0 + dist / (WALK * (0.85 + rnd() * .3)), col: (j * 7 + k) % 4, big: e.big });
    }
  }
}
FAC.forEach((f, i) => {
  const arr = EV.flatMap(e => e.pp).filter(p => p.fi === i).sort((a, b) => a.ta - b.ta);
  let last = -1e9;
  for (const p of arr) { p.ts = Math.max(p.ta, last + 1 / f.rate); last = p.ts; }
});
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(1, 1, 1), tmpP = new THREE.Vector3();
const slotPos = (f, rank, col) => [f.x + (col - (f.cols - 1) / 2) * 0.75, f.z0 - 1.0 - (rank / f.cols) * 0.75];

// 카메라: 끌어서 돌리기 · 버튼으로 시점 바꾸기
const VIEWS = { all: { tx: 46, tz: 5, az: 1.12, el: 0.40, zoom: 150 }, back: { tx: 74, tz: 4, az: 0.95, el: 0.55, zoom: 72 }, front: { tx: -66, tz: 4, az: -0.95, el: 0.55, zoom: 72 }, top: { tx: 0, tz: 3, az: 0.0, el: 1.25, zoom: 245 } };
const startView = HOT === 0 ? { ...VIEWS.all, tx: -46, az: -1.12 } : VIEWS.all;
VIEWS.all = startView;
let view = { ...VIEWS.all }, goal = { ...view };
if ($('scene').clientWidth < 620) { view = { ...VIEWS[HOT === 0 ? 'front' : 'back'], zoom: 96 }; goal = { ...view }; document.querySelectorAll('#views button').forEach(b => b.classList.toggle('on', b.dataset.v === (HOT === 0 ? 'front' : 'back'))); }
function placeCam() {
  const r = view.zoom;
  cam.position.set(view.tx + r * Math.sin(view.az) * Math.cos(view.el), r * Math.sin(view.el), view.tz + r * Math.cos(view.az) * Math.cos(view.el));
  cam.lookAt(view.tx, 0, view.tz);
}
function setView(v) { goal = { ...VIEWS[v] }; document.querySelectorAll('#views button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); }
document.querySelectorAll('#views button').forEach(b => b.onclick = () => setView(b.dataset.v));
// 끌어서 돌리기 · 두 손가락으로 확대. 손가락으로 위아래로 미는 것은 페이지 스크롤에 맡긴다(touch-action: pan-y)
let drag = null, pinch = null; const pts = new Map();
const zoomBy = k => { goal.zoom = clamp(goal.zoom * k, 35, 320); };
canvas.addEventListener('pointerdown', e => {
  pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), zoom: goal.zoom }; drag = null; }
  else drag = { x: e.clientX, y: e.clientY, az: goal.az, el: goal.el, touch: e.pointerType === 'touch', moved: false };
});
addEventListener('pointermove', e => {
  if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && pts.size === 2) { const [a, b] = [...pts.values()]; goal.zoom = clamp(pinch.zoom * pinch.d / Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])), 35, 320); return; }
  if (!drag) return;
  if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) drag.moved = true;
  goal.az = clamp(drag.az - (e.clientX - drag.x) * 0.004 / SC, -1.5, 1.5);
  if (!drag.touch) goal.el = clamp(drag.el + (e.clientY - drag.y) * 0.003 / SC, 0.18, 1.4);
});
const endPtr = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (e.type === 'pointerup' && drag && drag.touch && !drag.moved) tapCar(e); if (!pts.size) drag = null; };
addEventListener('pointerup', endPtr); addEventListener('pointercancel', endPtr);
$('bzin').onclick = () => zoomBy(0.8); $('bzout').onclick = () => zoomBy(1.25);
canvas.addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); goal.zoom = clamp(goal.zoom * (e.deltaY < 0 ? 0.89 : 1.12), 35, 320); }, { passive: false });
canvas.addEventListener('dblclick', () => setView('all'));

const ov = $('ov');
const mk = cls => { const d = document.createElement('div'); d.className = 'lbl ' + cls; ov.appendChild(d); return d; };
const L_car = Array.from({ length: 10 }, (_, i) => { const d = mk('car'); d.textContent = i + 1; return d; });
const L_cnt = Array.from({ length: 10 }, () => mk('cnt'));
const CL = []; FAC.forEach(f => { const c = CL.find(c => Math.abs(c.x - f.x) < 7); if (f.out === false) return; const nm = `${f.car}-${f.door} ${f.type === '에스컬레이터' ? '에스컬' : f.type}`; if (c) { c.names.push(nm); c.x = (c.x + f.x) / 2; } else CL.push({ x: f.x, z: f.z0, names: [nm] }); });
const L_fac = CL.map(c => { const d = mk('fac'); d.textContent = c.names.join(' · '); return d; });
const proj = (x, y, z) => { tmpP.set(x, y, z).project(cam); return [(tmpP.x + 1) / 2 * W3, (1 - tmpP.y) / 2 * H3]; };
const place = (el, x, y, z, show = true) => { if (!show) { el.style.display = 'none'; return; } const [sx, sy] = proj(x, y, z); if (sx < 30 || sx > W3 - 30 || sy < 70 || sy > H3 - 50 || tmpP.z > 1) { el.style.display = 'none'; return; } el.style.display = 'block'; el.style.left = sx + 'px'; el.style.top = sy + 'px'; };

const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let hoverCar = -1, hoverXY = [0, 0];
canvas.addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') return;
  const r = canvas.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(mouse, cam); const hit = ray.intersectObjects(train.children, true)[0];
  hoverCar = hit ? train.children.indexOf(hit.object.parent) : -1; hoverXY = [(e.clientX - r.left) / r.width * W3, (e.clientY - r.top) / r.height * H3];
});
canvas.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') hoverCar = -1; });
// 손가락으로 칸을 누르면 그 칸 숫자를 잠깐 보여 준다
let tapTimer = null;
function tapCar(e) {
  const r = canvas.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(mouse, cam); const hit = ray.intersectObjects(train.children, true)[0];
  hoverCar = hit ? train.children.indexOf(hit.object.parent) : -1; hoverXY = [(e.clientX - r.left) / r.width * W3, (e.clientY - r.top) / r.height * H3];
  clearTimeout(tapTimer); tapTimer = setTimeout(() => hoverCar = -1, 2600);
}

// ---------- 한 프레임 ----------
const judge = e => !ON ? ['', 'norm'] : e.big && e.alert ? ['미리 알림', 'ok'] : e.big ? ['큰 파도 · 알림 없음', 'miss'] : e.alert ? ['알림 · 실제는 보통', 'over'] : ['보통', 'norm'];
const hotOf = e => gsum(e.cars, G[HOT]);
const gmax = Math.max(120, ...EV.map(e => Math.max(...G.map(g => gsum(e.cars, g)))));
let lastLog = null, lastUi = 0;
function frame(t, smooth = true) {
  for (const k of ['tx', 'tz', 'az', 'el', 'zoom']) view[k] = smooth ? view[k] + (goal[k] - view[k]) * 0.12 : goal[k];
  placeCam();
  const cur = EV.filter(e => e.ts - 16 <= t && t < e.ts + DWELL + 14).pop();
  let tox = 400, open = false;
  if (cur) { const a = t - cur.ts; tox = a < 0 ? 260 * (1 - ease((a + 16) / 16)) : a < DWELL ? 0 : -260 * easeIn((a - DWELL) / 14); open = a > 0.5 && a < DWELL - 2; }
  train.position.x = tox; train.visible = Math.abs(tox) < 300;
  doorMats.forEach(m => { m.color.set(open ? (cur.big ? 0xF6B39B : 0xFFFFFF) : 0xD9DEE6); m.emissive.set(open ? (cur.big ? 0x5A1400 : 0x1C2A40) : 0x000000); });
  let n = 0; const wait = FAC.map(() => 0);
  for (const e of EV) {
    if (t < e.ts || t > e.ts + 420) continue;
    for (const p of e.pp) {
      if (t < p.t0 || n >= MAXP) continue;
      const f = FAC[p.fi], col = p.col % f.cols; let x, z, y = 0.8;
      if (t < p.ta) { const [sx, sz] = slotPos(f, Math.max(0, (p.ts - p.ta) * f.rate), col), u = (t - p.t0) / (p.ta - p.t0); x = p.x0 + (sx - p.x0) * u; z = p.z0 + (sz - p.z0) * u; }
      else if (t < p.ts) { [x, z] = slotPos(f, Math.max(0, (p.ts - t) * f.rate), col); wait[p.fi]++; }
      else if (t < p.ts + 4.5) { const u = (t - p.ts) / 4.5; x = f.x + (col - (f.cols - 1) / 2) * 0.6; z = f.z0 - 0.5 + u * 4.6; y = 0.8 - u * 2.6; if (f.type === '엘리베이터') { z = f.z0 + 0.4; y = 0.8; } }
      else continue;
      tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS); people.setMatrixAt(n, tmpM);
      people.setColorAt(n, p.big ? (p.col === 0 ? colN : colB) : (p.col === 0 ? colS : colN)); n++;
    }
  }
  people.count = n; people.instanceMatrix.needsUpdate = true; if (people.instanceColor) people.instanceColor.needsUpdate = true;
  FAC.forEach((f, i) => { const w = wait[i] * PER; f.ring.material.opacity = clamp(w / 60, 0, 0.5); const s = 1.4 + Math.sqrt(w) * 0.55; f.ring.scale.set(s, s, 1); });
  if (renderer) renderer.render(scene, cam);
  const a = cur ? t - cur.ts : -1e9;
  L_car.forEach((el, i) => place(el, carX(i + 1) + tox, 4.0, -1.95, train.visible));
  L_cnt.forEach((el, i) => { const sh = !!cur && a > 2 && a < DWELL + 6; if (sh) el.textContent = cur.cars[i]; place(el, carX(i + 1), 7.0, -1.95, sh && cur.cars[i] >= 30); });
  L_fac.forEach((el, i) => place(el, CL[i].x, 0.2, CL[i].z + 5.8, true));
  const tb = $('tipbox');
  if (hoverCar >= 0) {
    const e = cur && a > 0 ? cur : null; tb.style.display = 'block'; tb.style.left = hoverXY[0] + 14 + 'px'; tb.style.top = hoverXY[1] + 14 + 'px';
    tb.innerHTML = `<b>${hoverCar + 1}번째 칸</b><br>${e ? `${hm(e.ts)} 도착 ${e.train}편성<br>내린 사람 <b style="color:#E8542A">${e.cars[hoverCar]}명</b>` : '서 있는 열차 없음'}<br><span style="color:#8A93A3">이 시간대 평균 ${Math.round(statAt(t)[hoverCar])}명</span>`;
  } else tb.style.display = 'none';
  $('scSub').textContent = cur && a > 0 ? `${hm(cur.ts)} 도착 ${cur.train}편성 · ${cur.total}명 하차 · 점 하나 = 3명` : '점 하나 = 3명';
  $('clock').textContent = fmt(t);
  $('tlFill').style.width = clamp(tx(t), 0, 100) + '%'; $('tlKnob').style.left = clamp(tx(t), 0, 100) + '%';
  // 글자 판은 1초에 여섯 번만 바꾼다
  const nowMs = performance.now(); if (smooth && nowMs - lastUi < 160) return; lastUi = nowMs;
  $('speedLbl').textContent = playing ? `×${speed}` : '멈춤';
  // 타는 사람 안내(같은 15분대 평균)
  const st = statAt(t), tot = st.reduce((s, v) => s + v, 0) || 1, sh = st.map(v => v / tot * 100);
  const gsh = G.map(g => gsum(sh, g)), hot = gsh.indexOf(Math.max(...gsh));
  const per = i => gsh[i] / G[i].cars.length;
  const alt = G.map((g, i) => ({ g, i })).filter(o => o.i !== hot && o.g.walk && per(o.i) < per(hot) * .75).sort((x, y) => per(x.i) - per(y.i))[0];
  [...$('strip').children].forEach((el, i) => { el.style.background = sh[i] >= 12 ? '#E8542A' : sh[i] >= 8 ? '#F5B9A3' : '#DCE2EA'; });
  const nxt = EV.find(e => e.ts > t);
  $('nextTrain').textContent = nxt ? `${hm(nxt.ts)} 도착` : '--:--';
  const known = EV.filter(e => e.ts > t && e.avail !== null && t >= e.avail), nk = known[0];
  const calm = nk && nk.pred > MD.peak_mean ? EV.find(e => e.ts > nk.ts && e.avail !== null && t >= e.avail && e.pred <= MD.peak_mean) : null;
  const gl = g => `${g.cars[0]}~${g.cars[g.cars.length - 1]}번째 칸`;
  $('tip').innerHTML = (nk && nk.alert ? `<b>${hm(nk.ts)} 열차</b>는 내리는 사람이 아주 많을 것 같아요. ${G[hot].name} 계단 앞이 가장 붐벼요.<br>` : `이 시간에는 내리는 사람의 <b>${Math.round(gsh[hot])}%</b>가 ${gl(G[hot])}에서 나와요.<br>`)
    + (alt ? `출구 방향이 같다면 ${alt.g.name}(${gl(alt.g)}, ${Math.round(gsh[alt.i])}%) 쪽이 덜 붐벼요.` : '')
    + (calm ? `<div class="cta">${hm(calm.ts)} 열차는 보통이에요. 한 대 늦추면 덜 붐벼요</div>` : '');
  $('soon').innerHTML = EV.filter(e => e.ts > t).slice(0, 3).map(e => { const kn = e.avail !== null && t >= e.avail; const lv = !kn ? ['st', '아직 몰라요'] : ON && e.pred > MD.thr_alert ? ['hi', '매우 붐빔'] : e.pred > MD.peak_mean ? ['md', '붐빔'] : ['lo', '보통']; return `<div class="soon"><div><b class="num">${hm(e.ts)}</b> <span>${mmss(e.ts - t)} 뒤</span></div><div class="lv ${lv[0]}">${lv[1]}</div></div>`; }).join('') || '<div class="soon"><span>이 시간대에 더 들어오는 열차가 없어요.</span></div>';
  // 칸 묶음: 방금 선 열차가 내려놓은 사람
  const last = EV.filter(e => e.ts <= t).pop();
  G.forEach((g, i) => {
    const inflow = last && t - last.ts < 150 ? gsum(last.cars, g) : 0;
    $('g' + i).style.width = clamp(inflow / gmax, 0, 1) * 100 + '%';
    $('g' + i).style.background = last && last.big && inflow >= gmax * .5 ? 'linear-gradient(90deg,#F28B66,#E8542A)' : 'linear-gradient(90deg,#41547F,#17264A)';
    $('gv' + i).textContent = inflow; $('gs' + i).textContent = inflow ? `명 · 이 열차 하차의 ${Math.round(inflow / Math.max(last.total, 1) * 100)}%` : '명';
  });
  // 들어오는 열차
  $('upc').innerHTML = EV.filter(e => e.ts > t).slice(0, 4).map(e => {
    const kn = e.avail !== null && t >= e.avail;
    const p = kn ? `<span class="num">${e.pred}명</span><small>예상 하차</small>` : e.avail !== null ? `<span class="num" style="font-size:15px;color:#8A93A3;font-weight:600">${hm(e.avail)}</span><small>부터 예상</small>` : `<span style="font-size:14px;color:#8A93A3;font-weight:600">–</span><small>예상 없음</small>`;
    return `<div class="urow ${kn && e.alert ? 'alert-row' : ''}"><div class="eta num">${hm(e.ts)}</div><div><div class="w">${e.train}편성 · <span class="num">${mmss(e.ts - t)}</span> 뒤</div><div class="srcl">${kn ? (e.alert ? '큰 파도 알림 기준을 넘었어요' : '세 역 앞을 지났어요') : e.avail !== null ? '세 역 앞을 지나면 알 수 있어요' : '앞 구간 기록이 비어 있어요'}</div></div><div class="p">${p}</div></div>`;
  }).join('') || '<p class="note" style="margin-top:6px">이 시간대에 더 들어오는 열차가 없어요.</p>';
  // 알림
  const al = EV.find(e => e.alert && t >= e.avail && t < e.ts + 90), A = $('alert'), pill = $('alertPill');
  if (al && t < al.ts) {
    A.style.display = 'block'; A.className = 'alert';
    $('aK').textContent = '큰 파도 알림'; $('aH').textContent = `${hm(al.ts)} 도착 ${al.train}편성 · ${al.pred}명 예상`;
    $('aCd').textContent = mmss(al.ts - t) + ' 뒤'; $('aS').textContent = `알림 기준 ${MD.thr_alert}명을 넘었어요. ${G[HOT].name}(${gl(G[HOT])}) 계단 아래에 안전요원을 먼저 보내고 안내방송을 준비할 시간이에요.`;
    pill.style.display = 'block'; pill.textContent = `큰 파도 알림 · ${hm(al.ts)} 도착 · ${mmss(al.ts - t)} 뒤`;
  } else if (al) {
    A.style.display = 'block'; A.className = 'alert done';
    $('aK').textContent = al.big ? '큰 파도 도착 · 미리 알렸어요' : '도착 · 알림이 빗나갔어요'; $('aH').textContent = `${al.train}편성 ${al.total}명 하차 (예상 ${al.pred}명)`;
    $('aCd').textContent = `${G[HOT].name} ${hotOf(al)}명`; $('aS').textContent = `알림은 도착 ${mmss(al.ts - al.avail)} 전에 나갔어요.`;
    pill.style.display = 'none';
  } else { A.style.display = 'none'; pill.style.display = 'none'; }
  // 도착한 열차(바뀔 때만)
  const done = EV.filter(e => e.ts <= t).slice(-4).reverse(), sig = done.map(e => e.train + e.ts).join();
  if (sig !== lastLog) {
    lastLog = sig;
    $('log').innerHTML = done.map(e => { const [j, c] = judge(e); return `<tr class="r" data-t="${e.ts}"><td class="num">${hm(e.ts)}</td><td>${e.train}</td><td class="num">${e.pred ?? '–'}${e.pred === null ? '' : '명'}</td><td class="num"><b>${e.total}</b>명</td><td class="num">${hotOf(e)}명</td><td>${j ? `<span class="chip ${c}">${j}</span>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="6" style="color:#7C8595">아직 도착한 열차가 없어요.</td></tr>';
    document.querySelectorAll('#log tr.r').forEach(r => r.onclick = () => { now = Number(r.dataset.t) - 25; });
  }
}
// ---------- 재생 ----------
let prev = performance.now();
// 빈 승강장 건너뛰기: 내린 사람이 다 빠지고 다음 열차까지 한참 남았으면 다음 열차 30초 전으로 간다. 알림이 뜨는 순간은 건너뛰지 않는다
function skipIdle() {
  const nxt = EV.find(e => e.ts > now); if (!nxt || nxt.ts - now < 45) return;
  const last = EV.filter(e => e.ts <= now).pop(); if (last && now < last.ts + 170) return;
  if (EV.some(e => e.alert && e.avail <= now && now < e.ts)) return;
  let to = nxt.ts - 30; const al = EV.find(e => e.alert && e.avail > now && e.avail < to); if (al) to = al.avail - 4;
  if (to - now > 20) now = to;
}
function loop(ts) { const dt = Math.min(0.1, (ts - prev) / 1000); prev = ts; if (playing && !dragTL) { now += dt * speed; if ($('cSkip').checked) skipIdle(); if (now > T1) now = T0; } frame(now); requestAnimationFrame(loop); }
const setPlay = v => { playing = v; $('bplay').textContent = playing ? '❚❚' : '▶'; $('bplay').setAttribute('aria-label', playing ? '멈춤' : '재생'); };
const goTrain = dir => { const list = EV.filter(e => e.ts >= T0); if (!list.length) return; const cur = list.filter(e => e.ts - 12 <= now + 1).pop(); let k = cur ? list.indexOf(cur) + dir : (dir > 0 ? 0 : list.length - 1); if (dir < 0 && cur && now - (cur.ts - 12) > 20) k = list.indexOf(cur); k = dir < 0 ? Math.max(0, k) : k % list.length; now = list[k].ts - 12; };   // 처음 열차에서 뒤로 가면 그 열차 처음으로, 마지막에서 앞으로 가면 처음 열차로
$('bprevT').onclick = () => goTrain(-1); $('bnextT').onclick = () => goTrain(1);
const BIGS = EV.filter(e => e.big && e.ts >= T0);
if (BIGS.length) { $('bbig').hidden = false; $('bbig').onclick = () => { const e = BIGS.find(e => e.ts - 12 > now + 1) || BIGS[0]; now = e.alert && e.avail ? Math.max(T0, e.avail - 4) : e.ts - 12; }; }
addEventListener('keydown', e => {
  const t = e.target; if (e.metaKey || e.ctrlKey || e.altKey || t.matches('input, select, textarea')) return;
  if (e.key === ' ' && !t.matches('button, a')) setPlay(!playing);
  else if (e.key === 'ArrowRight') goTrain(1);
  else if (e.key === 'ArrowLeft') goTrain(-1);
  else if (e.key === 'ArrowUp') speed = Math.min(160, speed * 2);
  else if (e.key === 'ArrowDown') speed = Math.max(1, Math.round(speed / 2));
  else return;
  e.preventDefault();
});
$('bplay').onclick = () => setPlay(!playing);
$('bslow').onclick = () => speed = Math.max(1, Math.round(speed / 2));
$('bfast').onclick = () => speed = Math.min(160, speed * 2);
if (P.get('t')) { now = sec(P.get('t')); playing = false; $('bplay').textContent = '▶'; }
window.ready = true;
frame(now, false); requestAnimationFrame(loop);
