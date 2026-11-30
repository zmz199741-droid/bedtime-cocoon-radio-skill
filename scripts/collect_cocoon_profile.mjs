import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';

const BASE_DIR = process.cwd();
const TMP_DIR = path.join(BASE_DIR, '.tmp_profile');
fs.mkdirSync(TMP_DIR, { recursive: true });

function getBrowserHistoryCandidates() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return [
      { name: 'chrome_default', src: path.join(home, 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'History') },
      { name: 'chrome_profile1', src: path.join(home, 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Profile 1', 'History') },
      { name: 'edge_default', src: path.join(home, 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data', 'Default', 'History') },
    ];
  }
  if (process.platform === 'darwin') {
    return [
      { name: 'chrome_default', src: path.join(home, 'Library', 'Application Support', 'Google', 'Chrome', 'Default', 'History') },
      { name: 'edge_default', src: path.join(home, 'Library', 'Application Support', 'Microsoft Edge', 'Default', 'History') },
    ];
  }
  return [
    { name: 'chrome_default', src: path.join(home, '.config', 'google-chrome', 'Default', 'History') },
    { name: 'chromium_default', src: path.join(home, '.config', 'chromium', 'Default', 'History') },
  ];
}

const L3_DIMENSIONS = [
  { id: 'philosophy', name: '哲学与存在主义', focus: '时间观、自由意志、倦怠社会、斯多葛学派、意义建构与反效率反思' },
  { id: 'anthropology', name: '人类学与非现代文明', focus: '礼物经济、无国家社会、口述传统、非西方亲属与空间认知体系' },
  { id: 'ethics', name: '伦理学与道德困境', focus: '功利主义与义务论冲突、代际正义、记忆与遗忘的伦理、技术时代的责任边界' },
  { id: 'microhistory', name: '微观史与文明暗流', focus: '中世纪与近代早期普通人的真实命运、身份认同、瘟疫/气候如何改写制度' },
  { id: 'consciousness', name: '意识之谜与他者心智', focus: '章鱼/鲸类/群居昆虫的非人智能、语言如何塑造感知、时间的主观流速' },
  { id: 'aesthetics', name: '美学、建筑与古典音乐结构', focus: '哥特建筑与重力对抗、寂静美学、巴赫赋格与数学美、废墟与记忆' },
];

function getDomain(urlStr) {
  try { return new URL(urlStr).hostname.replace(/^www\./, ''); } catch { return ''; }
}

const nowMs = Date.now();
const sevenDaysAgoMs = nowMs - 7 * 24 * 3600 * 1000;
const domainCounts = new Map();
const recentSearchTerms = new Set();
const hourly = new Array(24).fill(0);
let totalVisits = 0;

for (const hf of getBrowserHistoryCandidates()) {
  if (!fs.existsSync(hf.src)) continue;
  const dst = path.join(TMP_DIR, `${hf.name}.sqlite`);
  try {
    fs.copyFileSync(hf.src, dst);
    const db = new DatabaseSync(dst, { readOnly: true });
    const rows = db.prepare(`
      SELECT url, title, visit_count, CAST(last_visit_time / 1000 AS INTEGER) AS last_ms
      FROM urls
      WHERE CAST(last_visit_time / 1000 AS INTEGER) >= ?
    `).all(sevenDaysAgoMs + 11644473600000);

    for (const r of rows) {
      const dom = getDomain(r.url);
      if (!dom) continue;
      const vc = Number(r.visit_count) || 1;
      totalVisits += vc;
      domainCounts.set(dom, (domainCounts.get(dom) || 0) + vc);
      const dt = new Date(Number(r.last_ms) - 11644473600000);
      if (!isNaN(dt.getTime())) hourly[dt.getHours()] += vc;

      try {
        const u = new URL(r.url);
        const q = u.searchParams.get('q') || u.searchParams.get('wd') || u.searchParams.get('keyword');
        if (q && q.trim().length >= 2 && q.trim().length <= 40) {
          recentSearchTerms.add(q.trim());
        }
      } catch {}
    }
    db.close();
  } catch (e) {
    console.warn(`跳过 ${hf.name}: ${e.message}`);
  }
}

// Optional: read local Codex session titles if present (never uploads raw logs)
const codexIdx = path.join(os.homedir(), '.codex', 'session_index.jsonl');
const recentAiTopics = [];
if (fs.existsSync(codexIdx)) {
  const cutoffIso = new Date(nowMs - 14 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const seen = new Set();
  for (const line of fs.readFileSync(codexIdx, 'utf8').split(/\r?\n/).filter(Boolean)) {
    try {
      const o = JSON.parse(line);
      const title = (o.thread_name || o.title || '').trim();
      const dt = (o.updated_at || '').slice(0, 10);
      if (!title || title === 'Guardian review' || dt < cutoffIso || seen.has(title)) continue;
      seen.add(title);
      recentAiTopics.push(title.slice(0, 50));
    } catch {}
  }
}

const historyPath = path.join(BASE_DIR, 'episodes_history.json');
let history = [];
if (fs.existsSync(historyPath)) {
  try { history = JSON.parse(fs.readFileSync(historyPath, 'utf8')); } catch {}
}

const nextEpNum = history.length + 1;
const nextDimension = L3_DIMENSIONS[history.length % L3_DIMENSIONS.length];
const topDomains = [...domainCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);

const snapshot = {
  generatedAt: new Date().toISOString(),
  nextEpisodeCode: `EP.${String(nextEpNum).padStart(2, '0')}`,
  dateStr: new Date().toLocaleDateString('sv-SE'),
  recentTotalVisits: totalVisits,
  hourlyDistribution: hourly,
  recentTopDomains: topDomains.map(([d, c]) => `${d}(${c})`),
  recentSearchSamples: [...recentSearchTerms].slice(0, 20),
  recentAiTopicSamples: recentAiTopics.slice(-15),
  suggestedL3Dimension: nextDimension,
  pastEpisodes: history.map(h => ({ code: h.episode, date: h.date, title: h.title, dimension: h.dimension, thinkers: h.thinkers || [] })),
};

const outPath = path.join(BASE_DIR, 'cocoon_snapshot.json');
fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2), 'utf8');
console.log('✓ 本地脱敏茧房快照已更新:', outPath);
console.log(`  下期编号: ${snapshot.nextEpisodeCode} | 建议 L3 破茧维度: ${nextDimension.name} | 近7天采样访问: ${totalVisits}`);
