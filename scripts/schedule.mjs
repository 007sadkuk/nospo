// 노스포 경기 일정 — 앞으로 열릴 경기만 모은다. 점수·결과는 아예 읽지도 저장하지도 않는다.
import { writeFileSync, readFileSync, existsSync } from 'node:fs';

const DAYS = 7;
const now = Date.now();
const kst = d => new Date(new Date(d).getTime() + 9 * 3600e3).toISOString();   // 한국 시각 문자열
const ymd = t => kst(t).slice(0, 10);
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36' };
const games = [];
const add = (sport, league, a, b, at, venue) => {
  const t = Date.parse(at);
  if (!a || !t || t < now - 30 * 864e5 || t > now + DAYS * 864e5) return;   // 지난 30일 ~ 앞으로 7일 (지난 경기는 시각·장소만 씀)
  games.push({ sport, league, teams: b ? `${a} vs ${b}` : a, at: new Date(t).toISOString(), date: ymd(t), time: kst(t).slice(11, 16), ...(venue ? { venue } : {}) });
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

// 축구 — football-data.org (무료 키는 깃허브 Secrets의 FOOTBALL_DATA_KEY)
const FD_LEAGUE = { PL: '프리미어리그', PD: '라리가', BL1: '분데스리가', SA: '세리에A', FL1: '리그1', CL: '챔피언스리그', ELC: 'EFL 챔피언십', DED: '에레디비시', PPL: '프리메이라리가', EC: '유로', WC: '월드컵' };
// 하이라이트 목록과 같은 한글 이름 (없으면 영어 짧은 이름 그대로)
const FD_TEAM = { 'Arsenal': '아스날', 'Aston Villa': '아스톤 빌라', 'Bournemouth': '본머스', 'Brentford': '브렌트포드', 'Brighton Hove': '브라이튼', 'Burnley': '번리', 'Chelsea': '첼시', 'Crystal Palace': '크리스탈 팰리스', 'Everton': '에버턴', 'Fulham': '풀럼', 'Leeds United': '리즈', 'Liverpool': '리버풀', 'Man City': '맨시티', 'Man United': '맨유', 'Newcastle': '뉴캐슬', 'Nottingham': '노팅엄', 'Sunderland': '선덜랜드', 'Tottenham': '토트넘', 'West Ham': '웨스트햄', 'Wolverhampton': '울버햄튼', 'Leicester City': '레스터', 'Southampton': '사우샘프턴', 'Ipswich Town': '입스위치', 'Hull City': '헐 시티', 'Birmingham': '버밍엄', 'Swansea': '스완지', 'Derby County': '더비 카운티',
  'Real Madrid': '레알 마드리드', 'Barça': '바르셀로나', 'Barcelona': '바르셀로나', 'Atleti': 'AT 마드리드', 'Athletic': '아틀레틱', 'Real Betis': '레알 베티스', 'Villarreal': '비야레알', 'Real Sociedad': '레알 소시에다드', 'Sevilla FC': '세비야', 'Valencia': '발렌시아', 'Getafe': '헤타페', 'Alavés': '알라베스', 'Elche': '엘체', 'Mallorca': '마요르카', 'Celta': '셀타 비고', 'Osasuna': '오사수나', 'Girona': '지로나', 'Rayo Vallecano': '라요 바예카노', 'Espanyol': '에스파뇰', 'Levante': '레반테', 'Real Oviedo': '오비에도',
  'Bayern': '바이에른 뮌헨', 'Dortmund': '도르트문트', 'RB Leipzig': '라이프치히', 'Leverkusen': '레버쿠젠', 'Frankfurt': '프랑크푸르트', 'Stuttgart': '슈투트가르트', 'Freiburg': '프라이부르크', 'Mainz': '마인츠', 'Union Berlin': '우니온 베를린', 'Augsburg': '아우크스부르크', 'Wolfsburg': '볼프스부르크', "M'gladbach": '묀헨글라트바흐', 'Bremen': '브레멘', 'Hoffenheim': '호펜하임', 'Heidenheim': '하이덴하임', 'St. Pauli': '장크트파울리', 'Hamburger SV': '함부르크', 'Köln': '쾰른', '1. FC Köln': '쾰른', 'Schalke': '샬케',
  'Inter': '인터 밀란', 'Milan': 'AC 밀란', 'Juventus': '유벤투스', 'Napoli': '나폴리', 'Roma': 'AS 로마', 'Lazio': '라치오', 'Atalanta': '아탈란타', 'Fiorentina': '피오렌티나', 'Bologna': '볼로냐', 'Como 1907': '코모', 'Genoa': '제노아', 'Parma': '파르마', 'Sassuolo': '사수올로', 'Torino': '토리노', 'Udinese': '우디네세', 'Cagliari': '칼리아리', 'Lecce': '레체', 'Verona': '베로나', 'Cremonese': '크레모네세', 'Pisa': '피사',
  'PSG': 'PSG', 'Marseille': '마르세유', 'Monaco': '모나코', 'Lille': '릴', 'Lyon': '리옹', 'Nice': '니스', 'Lens': '랑스', 'Rennes': '렌', 'Brest': '브레스트', 'Strasbourg': '스트라스부르', 'Nantes': '낭트', 'Toulouse': '툴루즈',
  'PSV': 'PSV', 'Feyenoord': '페예노르트', 'Ajax': '아약스', 'Porto': '포르투', 'Benfica': '벤피카', 'Sporting CP': '스포르팅', 'Galatasaray': '갈라타사라이', 'Club Brugge': '브뤼헤', 'Celtic': '셀틱', 'Bodø/Glimt': '글림트', 'Slavia Praha': '슬라비아 프라하', 'Olympiacos': '올림피아코스', 'Qarabağ': '카라바흐', 'Copenhagen': '코펜하겐', 'Kairat': '카이라트', 'Pafos': '파포스', 'Union SG': '위니옹 SG', 'Viking': '비킹', 'Sabah FK': '사바', 'PAE AEK': 'AEK 아테네', 'AEK Athens': 'AEK 아테네', 'Coventry City': '코번트리', 'Paderborn': '파더보른', 'Frosinone': '프로시노네' };
if (process.env.FOOTBALL_DATA_KEY) {
  try {
    const j = { matches: [] };   // 무료 키는 한 번에 10일까지만 → 지난 9일, 앞으로 7일 두 번 나눠서
    for (const [f, t2] of [[ymd(now - 30 * 864e5), ymd(now - 21 * 864e5)], [ymd(now - 20 * 864e5), ymd(now - 11 * 864e5)], [ymd(now - 10 * 864e5), ymd(now)], [from, to]]) {
      const r = await get(`https://api.football-data.org/v4/matches?dateFrom=${f}&dateTo=${t2}`, { 'X-Auth-Token': process.env.FOOTBALL_DATA_KEY });
      j.matches.push(...(r.matches || []));
    }
    let n = 0;
    for (const m of j.matches || []) {
      if (['POSTPONED', 'CANCELLED', 'SUSPENDED'].includes(m.status)) continue;   // 점수 칸은 읽지 않음
      const league = FD_LEAGUE[m.competition?.code];
      if (!league) continue;   // 사이트에서 다루지 않는 리그(브라질 등)는 빼기
      const ko = t => FD_TEAM[t?.shortName] || FD_TEAM[t?.name] || t?.shortName || t?.name;
      const before = games.length;
      add('soccer', league, ko(m.homeTeam), ko(m.awayTeam), m.utcDate, m.venue);
      n += games.length - before;
    }
    console.log(`축구: ${(j.matches || []).length}개 중 예정 ${n}`);
  } catch (e) { console.log('축구 실패: ' + e.message); }
} else console.log('축구: FOOTBALL_DATA_KEY 없음 — 건너뜀');

// NBA — ESPN 공개 일정, 팀 이름은 하이라이트 목록과 같은 한글로
const NBA_KO = { ATL: '애틀랜타', BOS: '보스턴', BKN: '브루클린', CHA: '샬럿', CHI: '시카고', CLE: '클리블랜드', DAL: '댈러스', DEN: '덴버', DET: '디트로이트', GS: '골든스테이트', GSW: '골든스테이트', HOU: '휴스턴', IND: '인디애나', LAC: 'LA 클리퍼스', LAL: 'LA 레이커스', MEM: '멤피스', MIA: '마이애미', MIL: '밀워키', MIN: '미네소타', NO: '뉴올리언스', NOP: '뉴올리언스', NY: '뉴욕', NYK: '뉴욕', OKC: '오클라호마시티', ORL: '올랜도', PHI: '필라델피아', PHX: '피닉스', POR: '포틀랜드', SAC: '새크라멘토', SA: '샌안토니오', SAS: '샌안토니오', TOR: '토론토', UTAH: '유타', UTA: '유타', WSH: '워싱턴', WAS: '워싱턴' };
try {
  let n = 0, all = 0;
  for (let i = -30; i <= DAYS; i++) {
    const day = new Date(now + i * 864e5).toISOString().slice(0, 10).replaceAll('-', '');   // ESPN은 미국 날짜 기준
    const j = await get(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${day}`);
    for (const ev of j.events || []) {
      all++;
      const c = ev.competitions?.[0]?.competitors || [];
      const home = c.find(x => x.homeAway === 'home')?.team, away = c.find(x => x.homeAway === 'away')?.team;
      const ko = t => NBA_KO[t?.abbreviation] || t?.shortDisplayName;
      const before = games.length;
      add('basketball', 'NBA', ko(away), ko(home), ev.date, ev.competitions?.[0]?.venue?.fullName);
      n += games.length - before;
    }
  }
  console.log(`NBA: ${all}개 중 예정 ${n}`);
} catch (e) { console.log('NBA 실패: ' + e.message); }

// UFC — ESPN 공개 일정 (대회 이름과 메인 이벤트)
try {
  const d = t => ymd(t).replaceAll('-', '');
  const j = await get(`https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard?dates=${d(now - 30 * 864e5)}-${d(now + DAYS * 864e5)}`);
  let n = 0;
  for (const ev of j.events || []) {
    const league = String(ev.name || 'UFC').split(':')[0].trim();
    const main = String(ev.name || '').split(':')[1]?.trim() || ev.shortName;
    const before = games.length;
    add('ufc', league, main, '', ev.date, ev.competitions?.[0]?.venue?.fullName);
    n += games.length - before;
  }
  console.log(`UFC: ${(j.events || []).length}개 중 예정 ${n}`);
} catch (e) { console.log('UFC 실패: ' + e.message); }

// 이미 시작한 경기도 30일 동안 남겨 둠 → 하이라이트에 '몇 시 경기·어디서'를 붙이는 데 씀 (점수는 원래 없음)
const prev = existsSync('schedule.json') ? (JSON.parse(readFileSync('schedule.json', 'utf8')).games || []) : [];
for (const g of prev) { const t = Date.parse(g.at); if (t < now && t > now - 30 * 864e5) games.push(g); }

// 같은 경기 중복 제거
const seen = new Set();
const out = games.filter(g => { const k = g.sport + g.teams + g.at; if (seen.has(k)) return false; seen.add(k); return true; })
  .sort((a, b) => a.at.localeCompare(b.at));
writeFileSync('schedule.json', JSON.stringify({ updated: new Date().toISOString(), games: out }));
console.log(`일정 ${out.length}경기 저장`);
