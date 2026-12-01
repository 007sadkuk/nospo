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
  const r = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(15000) });   // 오래 걸리면 포기
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.json();
}

// 네이버 스포츠 일정 (한글 팀 이름) — KBL·WKBL (해외 서버에서 막히면 건너뜀)
const NAVER = [
  ['basketball', 'basketball', 'kbl', 'KBL'],
  ['basketball', 'basketball', 'wkbl', 'WKBL'],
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

// NBA — ESPN 공개 일정, 팀 이름은 하이라이트 목록과 같은 한글로
const NBA_KO = { ATL: '애틀랜타', BOS: '보스턴', BKN: '브루클린', CHA: '샬럿', CHI: '시카고', CLE: '클리블랜드', DAL: '댈러스', DEN: '덴버', DET: '디트로이트', GS: '골든스테이트', GSW: '골든스테이트', HOU: '휴스턴', IND: '인디애나', LAC: 'LA 클리퍼스', LAL: 'LA 레이커스', MEM: '멤피스', MIA: '마이애미', MIL: '밀워키', MIN: '미네소타', NO: '뉴올리언스', NOP: '뉴올리언스', NY: '뉴욕', NYK: '뉴욕', OKC: '오클라호마시티', ORL: '올랜도', PHI: '필라델피아', PHX: '피닉스', POR: '포틀랜드', SAC: '새크라멘토', SA: '샌안토니오', SAS: '샌안토니오', TOR: '토론토', UTAH: '유타', UTA: '유타', WSH: '워싱턴', WAS: '워싱턴' };
try {
  let n = 0, all = 0;
  for (let i = 0; i <= DAYS; i++) {
    const day = new Date(now + i * 864e5).toISOString().slice(0, 10).replaceAll('-', '');   // ESPN은 미국 날짜 기준
    const j = await get(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${day}`);
    for (const ev of j.events || []) {
      all++;
      if (ev.status?.type?.state !== 'pre') continue;
      const c = ev.competitions?.[0]?.competitors || [];
      const home = c.find(x => x.homeAway === 'home')?.team, away = c.find(x => x.homeAway === 'away')?.team;
      const ko = t => NBA_KO[t?.abbreviation] || t?.shortDisplayName;
      const before = games.length;
      add('basketball', 'NBA', ko(away), ko(home), ev.date);
      n += games.length - before;
    }
  }
  console.log(`NBA: ${all}개 중 예정 ${n}`);
} catch (e) { console.log('NBA 실패: ' + e.message); }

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

// 같은 경기 중복 제거
const seen = new Set();
const out = games.filter(g => { const k = g.sport + g.teams + g.at; if (seen.has(k)) return false; seen.add(k); return true; })
  .sort((a, b) => a.at.localeCompare(b.at));
writeFileSync('schedule.json', JSON.stringify({ updated: new Date().toISOString(), games: out }));
console.log(`일정 ${out.length}경기 저장`);
