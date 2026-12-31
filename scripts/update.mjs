// 노스포 자동 수집 — 공식 채널·재생목록의 공개 페이지/RSS만 읽어서 data.json을 만든다.
// GitHub Actions에서 3시간마다 실행된다.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const VERSION = 4;
const KEEP_DAYS = 90;          // 이 기간 안의 경기만 보관 (사이트는 최근 2주를 기본으로 보여주고, 이전 경기는 달력으로 찾음)
const MAX_DATE_LOOKUPS = 150;  // 한 번 실행에 영상 페이지로 날짜 조회할 최대 수
const PAGE_ITEMS = 40;         // 재생목록/채널 페이지에서 최신 몇 개까지 볼지

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36',
  'Accept-Language': 'ko-KR,ko;q=0.9',
  'Cookie': 'CONSENT=YES+1; SOCS=CAI',
};
const readJson = (f, d) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : d);
const get = async url => {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.text();
};
const kstDate = iso => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
const decode = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'");

// ── 페이지에서 영상 목록 뽑기 ─────────────────────────────
function initialData(html) {
  const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  return m ? JSON.parse(m[1]) : null;
}
function lockups(data) {
  const out = [];
  JSON.stringify(data, (k, v) => {
    if (k === 'lockupViewModel' && v?.contentId && v.contentId.length === 11) {
      const md = v.metadata?.lockupMetadataViewModel;
      const t = md?.title?.content;
      const rows = (md?.metadata?.contentMetadataViewModel?.metadataRows || [])
        .flatMap(r => (r.metadataParts || []).map(p => p.text?.content || '')).join(' ');
      const len = JSON.stringify(v.contentImage || {}).match(/"text":"(\d{1,2}(?::\d{2}){1,2})"/)?.[1];   // 썸네일 위 영상 길이
      if (t) out.push({ id: v.contentId, title: t, ago: rows, ...(len ? { len } : {}) });
    }
    if (k === 'playlistVideoRenderer' && v?.videoId) out.push({ id: v.videoId, title: v.title?.runs?.[0]?.text || '', ...(v.lengthText?.simpleText ? { len: v.lengthText.simpleText } : {}) });
    if (k === 'videoRenderer' && v?.videoId) out.push({ id: v.videoId, title: v.title?.runs?.[0]?.text || '', ago: v.publishedTimeText?.simpleText || '', owner: v.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl || '', ...(v.lengthText?.simpleText ? { len: v.lengthText.simpleText } : {}) });
    return v;
  });
  return out;
}
async function rss(query) {
  const xml = await get('https://www.youtube.com/feeds/videos.xml?' + query);
  return xml.split('<entry>').slice(1).map(e => ({
    id: (e.match(/<yt:videoId>([^<]+)/) || [])[1],
    title: decode((e.match(/<title>([^<]*)/) || [])[1] || ''),
    date: kstDate((e.match(/<published>([^<]+)/) || [])[1]),
    at: (e.match(/<published>([^<]+)/) || [])[1],
  })).filter(x => x.id);
}
async function channelId(handle) {
  const html = await get('https://www.youtube.com/' + handle);
  const m = html.match(/"externalId":"(UC[\w-]{22})"/) || html.match(/channel\/(UC[\w-]{22})/);
  if (!m) throw new Error('채널 ID 못 찾음');
  return m[1];
}
async function collect(src) {
  const items = new Map();
  const add = list => list.forEach(x => { if (!items.has(x.id) || x.date) items.set(x.id, { ...items.get(x.id), ...x }); });
  if (src.search) {
    // 채널 안 검색 결과 (최신 목록에서 밀려난 경기도 찾을 수 있음)
    // 유튜브 전체 검색을 '최신 업로드순'으로 돌린 뒤, 그 채널 영상만 남김
    const q = `https://www.youtube.com/results?search_query=${encodeURIComponent(src.search)}&sp=CAISAhAB&hl=ko&gl=KR`;
    add(lockups(initialData(await get(q))).filter(x => !x.owner || x.owner.toLowerCase() === '/' + src.handle.toLowerCase()).slice(0, PAGE_ITEMS));
  } else if (src.playlist) {
    add(lockups(initialData(await get('https://www.youtube.com/playlist?list=' + src.playlist))).slice(0, PAGE_ITEMS));
    add(await rss('playlist_id=' + src.playlist));
  } else {
    const id = await channelId(src.handle);
    add(lockups(initialData(await get(`https://www.youtube.com/${src.handle}/videos`))).slice(0, PAGE_ITEMS));
    add(await rss('channel_id=' + id));
  }
  return [...items.values()];
}

// ── 날짜 추정 ─────────────────────────────────────────
// 1) RSS의 정확한 업로드 시각  2) 제목 속 날짜(10/12, 11.04)  3) "3시간 전" 같은 상대 시간
const UNIT = { 초: 1e3, 분: 6e4, 시간: 36e5, 일: 864e5, 주: 6048e5, 개월: 2592e6, 년: 31536e6 };
const EN_UNIT = { second: '초', minute: '분', hour: '시간', day: '일', week: '주', month: '개월', year: '년' };
function agoDate(text) {
  // GitHub 서버에서는 유튜브가 영어로 보여줄 때가 있어서 "3 weeks ago"도 읽음
  let m = (text || '').match(/(\d+)\s*(초|분|시간|일|주|개월|년)\s*전/);
  if (!m) { const e = (text || '').match(/(\d+)\s*(second|minute|hour|day|week|month|year)s?\s*ago/i); if (e) m = [e[0], e[1], EN_UNIT[e[2].toLowerCase()]]; }
  if (!m) return null;
  return { date: kstDate(new Date(Date.now() - Number(m[1]) * UNIT[m[2]]).toISOString()), coarse: ['주', '개월', '년'].includes(m[2]) };
}
function titleDate(title, ref) {
  const m = title.match(/(?:^|[\s(\[])(\d{1,2})[./](\d{1,2})(?=[\s)\]]|경기|$)/);
  if (!m) return null;
  const mo = Number(m[1]), d = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const now = new Date(ref || Date.now());
  let y = now.getUTCFullYear();
  if (mo > now.getUTCMonth() + 2) y -= 1;   // 12월에 1월 날짜 등 연도 넘어감 처리
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// ── 제목 해석 (점수·결과는 절대 저장하지 않음) ─────────────
const VS = /\s(?:vs\.?|VS|Vs|v)\s/;
function parseTeams(title) {
  const outside = title.replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)/g, ' ').split(/[|｜/·]|\s[Il]\s/);
  const inside = (title.match(/\[[^\]]*\]|【[^】]*】/g) || []).map(x => x.slice(1, -1));
  const seg = outside.find(p => VS.test(p)) || inside.find(p => VS.test(p));
  if (!seg) return null;
  const [a, b] = seg.split(VS);
  const clean = x => (x || '')
    .replace(/ㅣ.*$/, ' ')
    .replace(/\d+\s*[-:]\s*\d+/g, ' ')
    .replace(/(^|\s)\d+R(?=\s|$)/g, ' ')
    .replace(/(^|\s)(플레이오프|준플레이오프|준?PO|승강\s*PO|와일드카드|\d+차전|준결승|결승전?|8강|4강|16강)(?=\s|$)/g, ' ')
    .replace(/(^|\s)\d+라운드(?=\s|$)/g, ' ')
    .replace(/(^|\s)게임\s*\d+/g, ' ')
    .replace(/\d+\s*분/g, ' ')
    .replace(/하이라이트|HIGHLIGHTS?|Highlights?|H\/L|풀영상|FULL|매치|경기|요약/gi, ' ')
    .replace(/(^|\s)(풀|전체|주요)(?=\s|$)/g, ' ')
    .replace(/[^\p{L}\p{N}\s.&']/gu, ' ')
    .replace(/\s+/g, ' ').trim();
  const A = clean(a).split(' ').slice(-4).join(' ');
  const B = clean(b).split(' ').slice(0, 4).join(' ');
  return A && B ? { a: A, b: B } : null;
}
// 팀 이름 앞에 붙은 단계 표시(PO, 준PO, 승강PO) 떼기
function stripStage(t) { return String(t || '').replace(/^(준?PO|승강\s*PO|플레이오프|준플레이오프)\s+/, '').trim(); }
// 짧은 하이라이트: 제목에 분이 적힌 것(2분·3분·5분 하이라이트, 1분 요약) → 그 이름 그대로
// 풀 하이라이트: '풀 하이라이트'라고 적혔거나, SPOTV·TVING처럼 분 표시 없이 올라오는 긴 영상 (길이를 알 때 5분 미만이면 제외)
const LONG_CH = /SPOTV FOOTBALL|TVING/i;
const secs = len => String(len || '').split(':').reduce((a, x) => a * 60 + Number(x), 0);
function videoKind(rawTitle, len, league = '') {
  const title = rawTitle.normalize('NFKC');   // '２분'처럼 전각 숫자로 올라온 제목도 읽기
  const g = title.match(/게임\s*(\d+)/);
  if (g) return { kind: 'game', n: Number(g[1]), label: `게임 ${g[1]}` };
  if (/Full VOD|풀영상|풀경기|풀 경기|전체 경기/i.test(title)) return { kind: 'vod', label: '풀영상' };
  if (/풀\s*하이라이트/i.test(title)) return { kind: 'full', label: '풀 하이라이트' };
  const min = title.match(/(\d+)\s*분\s*(하이라이트|요약)/);
  if (min) return { kind: 'main', label: `${min[1]}분 ${min[2]}` };
  if ((LONG_CH.test(title) || /^KB[LO]/.test(league)) && /하이라이트/.test(title) && !(len && secs(len) < 300)) return { kind: 'full', label: '풀 하이라이트' };
  return { kind: 'main', label: '하이라이트' };
}
const SKIP = /주요장면|모음|클러치|인터뷰|TOP\s?\d|예고|프리뷰|리뷰|#shorts|쇼츠|현지해설|이슈/i;

function accept(src, title) {
  if (SKIP.test(title)) return null;
  if (src.must && !src.must.some(k => title.includes(k))) return null;
  if (src.kind === 'vod' && /분석|시크릿|토크|프리뷰/.test(title)) return null;
  if (src.exclude && new RegExp(src.exclude, 'i').test(title)) return null;
  let league = src.league;
  if (src.leagueFromBracket) {
    const br = (title.match(/\[([^\]]+)\]/) || [])[1] || '';
    const name = br.replace(/^\d+\/\d+\s*/, '').trim();
    if (src.bracketAllow && !src.bracketAllow.some(x => name.includes(x))) return null;
    if (!name || VS.test(name)) return null;
    league = LEAGUE_NAMES[name] || name;
  }
  return league;
}
const LEAGUE_NAMES = { UCL: '챔피언스리그', UEL: '유로파리그', UECL: '컨퍼런스리그', SPFL: '스코틀랜드 리그' };
const KBO_TEAMS = ['LG', 'KT', 'SSG', 'NC', '두산', 'KIA', '롯데', '삼성', '한화', '키움'];

// ── 실행 ─────────────────────────────────────────────
const sources = readJson('sources.json', []);
const old = readJson('data.json', {});
const dateCache = old.v === VERSION ? old.dates || {} : {};
const found = [];   // {id,title,date?,sport,league}
// 한국 선수: 채널이 올리는 '○○○ 주요장면' 같은 영상 제목에 이름이 나오면 그 경기에 표시
const KR = ['손흥민', '이강인', '김민재', '황희찬', '이재성', '황인범', '오현규', '설영우', '배준호', '양민혁', '정우영', '홍현석', '조규성', '김지수', '엄지성', '박승수', '윤도영', '카스트로프', '이한범', '정상빈', '이현주', '권혁규', '양현준', '김준홍', '백승호', '박용우', '이정후', '김혜성', '고석현', '유주상', '박준용', '최두호', '이정영', '정찬성', '김동현'];
const krClips = [];   // {title, names, date}

for (const src of sources) {
  const name = src.search ? `${src.handle} 검색 '${src.search}'` : src.playlist ? `재생목록 ${src.league}` : src.handle;
  try {
    const list = await collect(src);
    let n = 0;
    for (const it of list) {
      const krs = KR.filter(n => it.title.includes(n));
      if (krs.length) krClips.push({ title: it.title, names: krs, date: it.date || dateCache[it.id] || agoDate(it.ago)?.date || titleDate(it.title) });
      const league = accept(src, it.title);
      if (!league) continue;
      const t = parseTeams(it.title);
      if (!t) continue;
      if (src.sport === 'baseball' && !(KBO_TEAMS.some(k => t.a.includes(k)) && KBO_TEAMS.some(k => t.b.includes(k)))) continue;
      const vk = src.kind === 'vod' ? { kind: 'vod', label: '풀영상' } : videoKind(it.title, it.len, league);
      found.push({ ...it, ...t, sport: src.sport, league, ...vk });
      n++;
    }
    console.log(`✅ ${name}: 영상 ${list.length}개 중 경기 영상 ${n}개`);
    if (src.search) console.log('   예시:', list.slice(0, 3).map(x => `${x.title.slice(0, 25)} [${x.ago || x.date || '날짜없음'}]`).join(' / '));
  } catch (e) {
    console.log(`❌ ${name}: ${e.message}`);
  }
}

// 날짜: RSS → 제목 속 날짜 → "N시간 전" 순서로 정하고, 몇 주 전 영상만 영상 페이지에서 다시 확인
for (const f of found) {
  if (f.date) { dateCache[f.id] = f.date; continue; }
  if (dateCache[f.id]) continue;
  const td = titleDate(f.title);
  if (td) { dateCache[f.id] = td; continue; }
  const ad = agoDate(f.ago);
  if (ad && !ad.coarse) dateCache[f.id] = ad.date;
  else if (ad) f.coarse = ad.date;
}
const need = [...new Set(found.filter(f => !dateCache[f.id]).map(f => f.id))].slice(0, MAX_DATE_LOOKUPS);
for (let i = 0; i < need.length; i += 8) {
  await Promise.all(need.slice(i, i + 8).map(async id => {
    try {
      const html = await get('https://www.youtube.com/watch?v=' + id);
      const m = html.match(/"uploadDate":"([^"]+)"/) || html.match(/"publishDate":"([^"]+)"/)
        || html.match(/itemprop="uploadDate" content="([^"]+)"/);
      if (m) dateCache[id] = kstDate(m[1]);
    } catch {}
  }));
}
let fallback = 0;
for (const f of found) if (!dateCache[f.id] && f.coarse) { dateCache[f.id] = f.coarse; fallback++; }
console.log(`날짜 조회 ${need.length}개 · 대략 날짜 ${fallback}개`);

// 같은 경기(같은 종목·팀, 날짜 하루 이내)의 영상들을 한 카드로 묶음
const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
const matches = [];
// 영상 길이: 이번에 본 목록 + 예전 데이터
const LENS = new Map([...(old.matches || []).flatMap(m => (m.videos || []).filter(v => v.len).map(v => [v.id, v.len])), ...found.filter(f => f.len).map(f => [f.id, f.len])]);
const seen = new Set(readJson('manual.json', []).flatMap(m => (m.videos || []).map(v => v.id)));   // 직접 넣은 경기와 겹치지 않게
for (const f of found.sort((x, y) => (dateCache[y.id] || '').localeCompare(dateCache[x.id] || ''))) {
  const date = dateCache[f.id];
  if (!date || date < cutoff || seen.has(f.id)) continue;
  seen.add(f.id);
  const teams = `${f.a} vs ${f.b}`;
  const day = Date.parse(date);
  const win = (f.sport === 'lck' ? 4 : 1) * 864e5;   // LCK는 같은 시리즈 영상 날짜가 조금씩 달라서 넉넉히 묶음
  let m = matches.find(x => x.sport === f.sport && x.teams === teams && Math.abs(Date.parse(x.date) - day) <= win);
  if (!m) {
    m = { id: f.id, sport: f.sport, league: f.league, teams, date, videos: [] };
    if (f.at) m.time = new Date(f.at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' });   // 영상 올라온 시각 (한국 시간)
    matches.push(m);
  }
  if (date < m.date) m.date = date;
  if (!m.time && f.at) m.time = new Date(f.at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' });
  if (m.videos.some(v => v.kind === f.kind && v.n === f.n)) continue;
  const len = LENS.get(f.id);
  m.videos.push({ id: f.id, kind: f.kind, label: f.label, ...(f.n ? { n: f.n } : {}), ...(len ? { len } : {}) });
}
// 이번에 목록에서 안 보인 예전 경기도 그대로 보관 (채널 목록은 최신 영상만 보여주기 때문)
if (old.v === VERSION) {
  for (const m of old.matches || []) {
    if (m.manual || !m.date || m.date < cutoff) continue;
    // 이번에 일부 영상만 다시 보였으면, 안 보인 나머지(예: 풀 하이라이트)를 그 경기에 이어 붙임
    const cur = matches.find(x => x.videos.some(w => (m.videos || []).some(v => v.id === w.id)));
    if (cur) {
      for (const v of m.videos || []) if (!seen.has(v.id) && !cur.videos.some(w => w.kind === v.kind && w.n === v.n)) { cur.videos.push(v); seen.add(v.id); }
      continue;
    }
    if ((m.videos || []).some(v => seen.has(v.id))) continue;
    if (!sources.some(src => src.sport === m.sport)) continue;
    m.teams = m.teams.split(' vs ').map(stripStage).join(' vs ');   // 예전에 'PO 서울E'처럼 저장된 이름 정리
    // 같은 경기 카드가 이미 있으면 새로 만들지 않고 영상만 합침
    const same = matches.find(x => x.sport === m.sport && x.teams === m.teams && Math.abs(Date.parse(x.date) - Date.parse(m.date)) <= 864e5);
    if (same) {
      for (const v of m.videos || []) if (!same.videos.some(w => w.kind === v.kind && w.n === v.n)) same.videos.push(v);
      (m.videos || []).forEach(v => seen.add(v.id));
      continue;
    }
    matches.push(m);
    (m.videos || []).forEach(v => seen.add(v.id));
  }
}
const oldTime = new Map((old.matches || []).flatMap(m => (m.videos || []).map(v => [v.id, m.time])).filter(x => x[1]));
for (const m of matches) if (!m.time) { const t = m.videos.map(v => oldTime.get(v.id)).find(Boolean); if (t) m.time = t; }
for (const m of matches) {
  const order = { main: 0, full: 1, vod: 2, game: 3 };
  m.videos.sort((a, b) => order[a.kind] - order[b.kind] || (a.n || 0) - (b.n || 0));
}

// 한국 선수 표시: 같은 두 팀 이름이 들어간 선수 영상이 있거나, 격투기처럼 선수 이름이 곧 팀 이름일 때
const oldKr = new Map((old.matches || []).filter(m => m.kr).flatMap(m => (m.videos || []).map(v => [v.id, m.kr])));
for (const m of matches) {
  const [a, b = ''] = m.teams.split(' vs ');
  const names = new Set(m.videos.flatMap(v => oldKr.get(v.id) || []));
  KR.filter(n => a.includes(n) || b.includes(n)).forEach(n => names.add(n));
  for (const c of krClips) {
    if (!c.title.includes(a) || !c.title.includes(b)) continue;
    if (c.date && Math.abs(Date.parse(c.date) - Date.parse(m.date)) > 3 * 864e5) continue;
    c.names.forEach(n => names.add(n));
  }
  // 국내 리그는 전부 한국 선수라 표시 안 함 / 이적한 선수는 지금 팀 경기에만
  const CLUB = { '손흥민': /LAFC|로스앤젤레스|LA FC/ };
  const list = /K리그|KBO|KBL|WKBL|LCK/.test(m.league) ? [] : [...names].filter(n => !CLUB[n] || CLUB[n].test(m.teams));
  if (list.length) m.kr = list; else delete m.kr;
}
console.log(`한국 선수 표시: ${matches.filter(m => m.kr).length}경기`);

const manual = readJson('manual.json', []);
const all = [...manual, ...matches].sort((a, b) => b.date.localeCompare(a.date));
if (!all.length) { console.log('경기를 하나도 못 찾음 — data.json 유지'); process.exit(0); }

const keepDates = {};
for (const m of all) for (const v of m.videos || []) if (dateCache[v.id]) keepDates[v.id] = dateCache[v.id];
writeFileSync('data.json', JSON.stringify({ v: VERSION, updated: new Date().toISOString(), matches: all, dates: keepDates }));
const count = s => all.filter(m => m.sport === s).length;
console.log(`저장: 축구 ${count('soccer')} · 야구 ${count('baseball')} · 농구 ${count('basketball')} · LCK ${count('lck')} · UFC ${count('ufc')}`);
