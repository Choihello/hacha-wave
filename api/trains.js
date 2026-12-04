// 지금 4호선 열차가 어디 있는지: 서울 열린데이터광장 실시간 열차 위치를 받아 진접~사당 구간만 추려 돌려준다.
// 키는 Vercel 환경 변수 SEOUL_SUBWAY_KEY(하루 1,000회 제한)라서 응답을 90초 동안 CDN에 둔다.
// 서울시 API가 해외에서 오는 요청에 자주 답하지 않아, 함수는 서울(icn1)에서 돌린다(vercel.json의 regions).
const ORDER = ['진접', '오남', '별내별가람', '당고개', '상계', '노원', '창동', '쌍문', '수유', '미아', '미아사거리', '길음', '성신여대입구', '한성대입구', '혜화',
  '동대문', '동대문역사문화공원', '충무로', '명동', '회현', '서울역', '숙대입구', '삼각지', '신용산', '이촌', '동작', '총신대입구', '사당'];
const RENAME = { 불암산: '당고개', 서울: '서울역', 이수: '총신대입구' };
const norm = s => { s = String(s || '').replace(/\(.*?\)/g, '').trim(); return RENAME[s] || s; };

module.exports = async (req, res) => {
  const key = process.env.SEOUL_SUBWAY_KEY;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!key) { res.statusCode = 503; return res.end(JSON.stringify({ ok: false, reason: 'no-key' })); }
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 5000);
    const r = await fetch(`http://swopenapi.seoul.go.kr/api/subway/${key}/json/realtimePosition/0/200/${encodeURIComponent('4호선')}`, { signal: ctl.signal });
    clearTimeout(to);
    const d = await r.json();
    const list = d.realtimePositionList;
    if (!Array.isArray(list)) {
      const code = d.code || (d.errorMessage && d.errorMessage.code) || 'unknown';
      // INFO-200: 운행 중인 열차 없음(새벽)
      res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
      return res.end(JSON.stringify({ ok: code === 'INFO-200', reason: code === 'INFO-200' ? 'no-trains' : code, trains: [], at: null }));
    }
    const trains = []; const seen = new Set();
    list.sort((x, y) => (x.recptnDt < y.recptnDt ? 1 : -1));   // 같은 열차가 두 번 오면 최근 것만
    for (const t of list) {
      if (seen.has(t.trainNo)) continue; seen.add(t.trainNo);
      const st = norm(t.statnNm), i = ORDER.indexOf(st);
      if (i < 0) continue;
      trains.push({ no: t.trainNo, si: i, dir: t.updnLine === '0' ? '상행' : '하행', st: Number(t.trainSttus), to: norm(t.statnTnm), last: t.lstcarAt === '1', at: t.recptnDt });
    }
    const at = list.reduce((m, t) => t.recptnDt > m ? t.recptnDt : m, '');
    res.setHeader('Cache-Control', 'public, s-maxage=90, stale-while-revalidate=180');
    res.end(JSON.stringify({ ok: true, at, total: list.length, trains }));
  } catch (e) {
    res.statusCode = 502; res.setHeader('Cache-Control', 'public, s-maxage=30');
    res.end(JSON.stringify({ ok: false, reason: 'fetch-failed' }));
  }
};
