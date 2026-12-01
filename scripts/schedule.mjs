// 노스포 경기 일정 — 앞으로 열릴 경기만 모은다. 점수·결과는 아예 읽지도 저장하지도 않는다.
import { writeFileSync } from 'node:fs';

const DAYS = 7;
const now = Date.now();
const kst = d => new Date(new Date(d).getTime() + 9 * 3600e3).toISOString();   // 한국 시각 문자열
const ymd = t => kst(t).slice(0, 10);
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36' };
const games = [];
const add = (sport, league, a, b, at) => {
  const t = Date.parse(at);
  if (!a || !t || t < now || t > now + DAYS * 864e5) return;   // 이미 시작한 경기는 버림
  games.push({ sport, league, teams: b ? `${a} vs ${b}` : a, at: new Date(t).toISOString(), date: ymd(t), time: kst(t).slice(11, 16) });
};
async function get(url, headers = {}) {
  const r = await fetch(url, { headers: { ...UA, ...headers } });
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.json();
}

// 네이버 스포츠 일정 (한글 팀 이름) — KBL·WKBL·NBA·KBO·LCK
const NAVER = [
  ['basketball', 'basketball', 'kbl', 'KBL'],
  ['basketball', 'basketball', 'wkbl', 'WKBL'],
  ['basketball', 'basketball', 'nba', 'NBA'],
  ['baseball', 'kbaseball', 'kbo', 'KBO'],
  ['lck', 'esports', 'lck', 'LCK'],
  ['lck', 'lol', 'lck', 'LCK'],
];
const from = ymd(now), to = ymd(now + DAYS * 864e5);
for (const [sport, up, cat, league] of NAVER) {
  try {
    const j = await get(`https://api-gw.sports.naver.com/schedule/games?fields=basic&upperCategoryId=${up}&categoryId=${cat}&fromDate=${from}&toDate=${to}&size=500`, { Referer: 'https://m.sports.naver.com/', Origin: 'https://m.sports.naver.com' });
    const list = j?.result?.games || [];
    let n = 0;
    for (const g of list) {
      if (g.cancel || (g.statusCode && g.statusCode !== 'BEFORE')) continue;
      const at = g.gameDateTime ? g.gameDateTime + '+09:00' : null;   // 네이버 시각은 한국 시각
      const before = games.length;
      add(sport, league, g.homeTeamName, g.awayTeamName, at);
      n += games.length - before;
    }
    console.log(`${league}(${up}/${cat}): ${list.length}개 중 예정 ${n}`);
  } catch (e) { console.log(`${league}(${up}/${cat}) 실패: ${e.message}`); }
}

// UFC — ESPN 공개 일정 (대회 이름과 메인 이벤트)
try {
  const d = t => ymd(t).replaceAll('-', '');
  const j = await get(`https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard?dates=${d(now)}-${d(now + DAYS * 864e5)}`);
  let n = 0;
  for (const ev of j.events || []) {
    if (ev.status?.type?.state && ev.status.type.state !== 'pre') continue;
    const league = String(ev.name || 'UFC').split(':')[0].trim();
    const main = String(ev.name || '').split(':')[1]?.trim() || ev.shortName;
    const before = games.length;
    add('ufc', league, main, '', ev.date);
    n += games.length - before;
  }
  console.log(`UFC: ${(j.events || []).length}개 중 예정 ${n}`);
} catch (e) { console.log('UFC 실패: ' + e.message); }

// 같은 경기 중복 제거 (LCK 두 주소)
const seen = new Set();
const out = games.filter(g => { const k = g.sport + g.teams + g.at; if (seen.has(k)) return false; seen.add(k); return true; })
  .sort((a, b) => a.at.localeCompare(b.at));
writeFileSync('schedule.json', JSON.stringify({ updated: new Date().toISOString(), games: out }));
console.log(`일정 ${out.length}경기 저장`);
