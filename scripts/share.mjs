// 노스포 공유 페이지 — 경기마다 m/<id>.html을 만든다.
// 메신저(카톡 등)가 링크 미리보기를 만들 때 읽는 정보(제목·설명·이미지)만 담고, 사람이 열면 바로 그 경기로 넘어간다.
// 미리보기에는 팀 이름과 리그만 넣고 점수·결과는 절대 넣지 않는다.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, existsSync } from 'node:fs';

const SITE = 'https://nospo.siume.co.kr';
const SPORT_NAME = { soccer: '축구', baseball: '야구', basketball: '농구', lck: 'LCK', ufc: '격투기' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeId = id => /^[A-Za-z0-9_-]+$/.test(id);

const data = JSON.parse(readFileSync('data.json', 'utf8'));
// 경기 일시: schedule.json에서 같은 종목·같은 팀·날짜 ±2일인 경기를 찾음 (사이트 목록과 같은 방식). 없으면 영상 올라온 날짜
const sched = existsSync('schedule.json') ? (JSON.parse(readFileSync('schedule.json', 'utf8')).games || []) : [];
const nm = s => String(s || '').normalize('NFC').replace(/[\s.\-'·]/g, '').toLowerCase();
const same = (x, y) => { x = nm(x); y = nm(y); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const dayText = d => { const t = new Date(d + 'T00:00:00Z'); return `${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일(${WD[t.getUTCDay()]})`; };
function when(m) {
  const [a, b = ''] = String(m.teams).split(' vs ');
  const day = Date.parse(m.date);
  const g = sched.find(g => g.sport === m.sport && Date.parse(g.at) < Date.now() && Math.abs(Date.parse(g.date) - day) <= 2 * 864e5 && (() => {
    const [c, d = ''] = String(g.teams).split(' vs ');
    return (same(a, c) && same(b, d)) || (same(a, d) && same(b, c));
  })());
  if (g) return `${dayText(g.date)} ${g.time} 경기`;
  return m.date ? dayText(m.date) : '';
}
const matches = (data.matches || []).filter(m => m.id && safeId(m.id) && m.teams);
mkdirSync('m', { recursive: true });

const keep = new Set();
let written = 0;
for (const m of matches) {
  const file = `m/${m.id}.html`;
  keep.add(`${m.id}.html`);
  const teams = String(m.teams).normalize('NFC');
  const sport = SPORT_NAME[m.sport] ? m.sport : 'soccer';
  const title = `${teams} 하이라이트`;
  const desc = `${[m.league, when(m)].filter(Boolean).join(' · ')} · 결과는 숨겼어요. 스포 없이 보세요.`;
  const to = `/?m=${m.id}`;
  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<title>${esc(title)} · 노스포</title>
<meta name="robots" content="noindex">
<meta name="nospo-date" content="${esc(m.date || '')}">
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="노스포">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE}/m/${m.id}.html">
<meta property="og:image" content="${SITE}/og/${sport}.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE}/og/${sport}.jpg">
<meta http-equiv="refresh" content="0;url=${to}">
<link rel="canonical" href="${SITE}/">
</head>
<body><script>location.replace(${JSON.stringify(to)})</script><a href="${to}">노스포에서 보기</a></body>
</html>
`;
  if (!existsSync(file) || readFileSync(file, 'utf8') !== html) { writeFileSync(file, html); written++; }
}
// 목록에서 빠진 경기 페이지는 경기 날짜로부터 60일이 지나면 지움 (이미 보낸 공유 링크가 한동안은 열리게)
const cutoff = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
let removed = 0;
for (const f of readdirSync('m')) {
  if (!f.endsWith('.html') || keep.has(f)) continue;
  const d = (readFileSync(`m/${f}`, 'utf8').match(/name="nospo-date" content="([0-9-]*)"/) || [])[1] || '';
  if (!d || d < cutoff) { unlinkSync(`m/${f}`); removed++; }
}
console.log(`공유 페이지: ${matches.length}개 (새로 씀 ${written}, 지움 ${removed})`);
