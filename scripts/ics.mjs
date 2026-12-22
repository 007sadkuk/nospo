// 팀별 경기 일정 캘린더(.ics) 만들기 — 휴대폰 캘린더에서 '구독'하면 자동으로 계속 업데이트됨
// schedule.json → cal/<종목>-<해시>.ics + cal/index.json({"종목|팀": "파일"})
// 결과(점수)는 넣지 않음. 일정(누구 vs 누구, 시각)만.
import fs from 'fs';
import crypto from 'crypto';

const SITE = 'https://nospo.siume.co.kr';
// index.html 의 ALIAS 와 같게 유지 (같은 팀 다른 이름 → 한 이름)
const ALIAS = { 'KB 스타즈': 'KB스타즈', 'AS로마': 'AS 로마', 'AT. 마드리드': 'AT 마드리드', '맨체스터 시티': '맨시티', 'C.브뤼헤': '브뤼헤', '클뤼프 브뤼헤': '브뤼헤',
  'C.팰리스': '크리스탈 팰리스', '아스톤빌라': '아스톤 빌라', '소시에다드': '레알 소시에다드', '베르셰바': '하포엘 베르셰바', '아테네': 'AEK 아테네', '빌바오': '아틀레틱',
  '맨체스터 유나이티드': '맨유', '토트넘 홋스퍼': '토트넘', 'PAE AEK': 'AEK 아테네', 'Viking': '비킹', 'Sabah FK': '사바' };
const SPORT = { soccer: '축구', baseball: '야구', basketball: '농구', lck: 'LCK', ufc: '격투기' };
const HOURS = { soccer: 2, baseball: 3.5, basketball: 2.5, lck: 4, ufc: 4 };

const games = (JSON.parse(fs.readFileSync('schedule.json', 'utf8')).games || []);
const canon = t => { t = String(t).normalize('NFC').trim(); return ALIAS[t] || t; };
const slug = (sport, team) => `${sport}-${crypto.createHash('sha1').update(sport + '|' + team).digest('hex').slice(0, 10)}`;
const stamp = d => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
// 한 줄 75바이트 넘으면 접기 (RFC 5545)
const fold = line => { const out = []; let cur = '', n = 0; for (const ch of line) { const b = Buffer.byteLength(ch); if (n + b > 73) { out.push(cur); cur = ' '; n = 1; } cur += ch; n += b; } out.push(cur); return out.join('\r\n'); };

const byTeam = new Map();
for (const g of games) {
  if (!g.at || !g.teams || !SPORT[g.sport]) continue;
  const teams = String(g.teams).split(' vs ').map(canon).filter(Boolean);
  for (const t of teams) {
    const k = g.sport + '|' + t;
    if (!byTeam.has(k)) byTeam.set(k, []);
    byTeam.get(k).push({ ...g, teams: teams.join(' vs ') });
  }
}

fs.mkdirSync('cal', { recursive: true });
const index = {}, keep = new Set(['index.json']);
for (const [k, list] of byTeam) {
  const [sport, team] = k.split('|');
  const file = slug(sport, team) + '.ics';
  index[k] = file; keep.add(file);
  const ev = list.sort((a, b) => a.at.localeCompare(b.at)).map(g => [
    'BEGIN:VEVENT',
    `UID:${crypto.createHash('sha1').update(g.sport + g.teams + g.at).digest('hex')}@nospo`,
    `DTSTAMP:${stamp(g.at)}`,
    `DTSTART:${stamp(g.at)}`,
    `DTEND:${stamp(Date.parse(g.at) + HOURS[g.sport] * 36e5)}`,
    `SUMMARY:${esc(`${g.teams} (${g.league || SPORT[g.sport]})`)}`,
    ...(g.venue ? [`LOCATION:${esc(g.venue)}`] : []),
    `DESCRIPTION:${esc(`경기 끝나면 노스포에서 결과 없이 하이라이트 보기\n${SITE}/`)}`,
    `URL:${SITE}/`,
    'END:VEVENT',
  ].map(fold).join('\r\n'));
  const cal = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//nospo//schedule//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    fold(`X-WR-CALNAME:${esc(`${team} 경기 일정 · 노스포`)}`), 'X-WR-TIMEZONE:Asia/Seoul', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
    ...ev, 'END:VCALENDAR'].join('\r\n') + '\r\n';
  const path = 'cal/' + file;
  if (!fs.existsSync(path) || fs.readFileSync(path, 'utf8') !== cal) fs.writeFileSync(path, cal);
}
fs.writeFileSync('cal/index.json', JSON.stringify(index));
// 일정에서 사라진 팀 파일은 그대로 둠(이미 구독한 사람 캘린더가 깨지지 않게). 30개월 이상 쌓이면 그때 정리.
console.log('calendars:', byTeam.size);
