// 지금 멈춘 승강기: 서울 열린데이터광장 「교통약자 이용시설 승강기 가동현황」(SeoulMetroFaciInfo)에서 4호선 당고개~사당만 추려 돌려준다.
// 키는 Vercel 환경 변수 SEOUL_OPEN_KEY. 원자료가 5분마다 바뀌어 응답을 5분 동안 CDN에 둔다.
const ORDER = ['진접', '오남', '별내별가람', '당고개', '상계', '노원', '창동', '쌍문', '수유', '미아', '미아사거리', '길음', '성신여대입구', '한성대입구', '혜화',
  '동대문', '동대문역사문화공원', '충무로', '명동', '회현', '서울역', '숙대입구', '삼각지', '신용산', '이촌', '동작', '총신대입구', '사당', '남태령'];
const RENAME = { 불암산: '당고개', 서울: '서울역', 이수: '총신대입구' };
const norm = s => { s = String(s || '').replace(/\(.*?\)/g, '').trim(); return RENAME[s] || s; };
const floor = s => { const m = String(s).trim().match(/^(?:B(\d+)|(\d+)F|(M))$/i); return !m ? null : m[1] ? -Number(m[1]) : m[2] ? Number(m[2]) : -1.5; };

module.exports = async (req, res) => {
  const key = process.env.SEOUL_OPEN_KEY;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!key) { res.statusCode = 503; return res.end(JSON.stringify({ ok: false, reason: 'no-key' })); }
  try {
    const page = async (a, b) => {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 9000);
      const d = await fetch(`http://openapi.seoul.go.kr:8088/${key}/json/SeoulMetroFaciInfo/${a}/${b}/`, { signal: ctl.signal }).then(r => r.json());
      clearTimeout(to); return d.SeoulMetroFaciInfo || { row: [], bad: d };
    };
    const first = await page(1, 1000);
    if (!first.row || first.bad) { res.setHeader('Cache-Control', 'public, s-maxage=60'); return res.end(JSON.stringify({ ok: false, reason: 'bad-response' })); }
    const total = Number(first.list_total_count) || first.row.length; const rest = [];
    for (let a = 1001; a <= total; a += 1000) rest.push(page(a, a + 999));
    const rows = first.row.concat(...(await Promise.all(rest)).map(p => p.row || []));
    const list = [];
    for (const r of rows) {
      const code = Number(r.STN_CD); if (!(code >= 409 && code <= 433)) continue;
      const si = code - 406, sec = String(r.OPR_SEC || '').split('-').map(floor), doors = [];
      for (const m of String(r.INSTL_PSTN || '').matchAll(/([^\s,()]+)\s*방면\s*(\d+)-(\d)/g)) {
        const tw = norm(m[1]); const dir = tw === ORDER[si + 1] ? '하행' : tw === ORDER[si - 1] ? '상행' : null;
        if (dir) doors.push({ dir, car: Number(m[2]), door: Number(m[3]) });
      }
      list.push({ si, type: r.ELVTR_SE, pos: String(r.INSTL_PSTN || '').trim(), sec, ok: r.USE_YN === '사용가능', state: r.USE_YN, doors, concourse: /대합실|통로|출입구|출구/.test(r.INSTL_PSTN || '') });
    }
    // 승강장 층: 문 앞에 있는 것들이 닿는 층 가운데 지하역은 가장 깊은 층, 지상역은 가장 높은 층
    const plat = {};
    for (const o of list) { if (!o.doors.length || o.concourse) continue; for (const f of o.sec) { if (f === null) continue; const p = plat[o.si]; plat[o.si] = p === undefined ? f : (f < 0 || p < 0 ? Math.min(p, f) : Math.max(p, f)); } }
    for (const o of list) o.leave = o.doors.length && !o.concourse && o.sec[0] !== null ? o.sec[0] === plat[o.si] : null;   // 승강장에서 나가는 쪽인지
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=900');
    res.end(JSON.stringify({ ok: true, at: new Date().toISOString(), total: list.length, down: list.filter(o => !o.ok).length, list }));
  } catch (e) {
    res.statusCode = 502; res.setHeader('Cache-Control', 'public, s-maxage=30');
    res.end(JSON.stringify({ ok: false, reason: 'fetch-failed' }));
  }
};
