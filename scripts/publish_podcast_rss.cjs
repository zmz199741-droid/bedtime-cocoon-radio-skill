const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BASE_DIR = process.cwd();
const CFG_PATH = path.join(BASE_DIR, 'podcast_config.json');
const RSS_ITEMS_PATH = path.join(BASE_DIR, 'podcast_episodes.json');
const HISTORY_PATH = path.join(BASE_DIR, 'episodes_history.json');
const RELEASE_TAG = 'podcast-audio';
const PROXY_URL = (process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '').trim();
const CURL_BIN = process.platform === 'win32' ? 'curl.exe' : 'curl';

function xmlEscape(s) {
  return String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function fmtItunesDuration(sec) {
  const s = Math.max(60, Math.round(Number(sec) || 900));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function buildShownotesHtml(data) {
  const parts = [
    `<p><strong>${xmlEscape(data.episode)} · ${xmlEscape(data.date)}</strong></p>`,
    `<p>${xmlEscape(data.subtitle || '')}</p>`,
    `<p><em>${xmlEscape(data.cocoonTag || 'L3 深度世界观撞击')}</em></p>`,
    '<hr/>',
  ];
  for (const ch of data.chapters || []) {
    parts.push(`<h3>${xmlEscape(ch.tag)} · ${xmlEscape(ch.title)}</h3>`);
    if (ch.summary) parts.push(`<p><blockquote>${xmlEscape(ch.summary)}</blockquote></p>`);
    for (const p of ch.paragraphs || []) parts.push(`<p>${xmlEscape(p)}</p>`);
  }
  return parts.join('\n');
}

function curlGhJson(method, apiUrl, token, bodyObj) {
  const args = [
    '-sS', '--max-time', '180', '-X', method,
    '-H', `Authorization: Bearer ${token}`,
    '-H', 'Accept: application/vnd.github+json',
    '-H', 'X-GitHub-Api-Version: 2022-11-28',
    '-H', 'User-Agent: bedtime-cocoon-radio-skill',
    '-H', 'Expect:',
  ];
  if (PROXY_URL) args.push('-x', PROXY_URL);
  let tmp = null;
  if (bodyObj) {
    tmp = path.join(BASE_DIR, '.tmp_rss_gh.json');
    fs.writeFileSync(tmp, JSON.stringify(bodyObj), 'utf8');
    args.push('-H', 'Content-Type: application/json', '--data-binary', `@${tmp}`);
  }
  args.push(apiUrl);
  try {
    const raw = execFileSync(CURL_BIN, args, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
    let data = {};
    try { data = JSON.parse(raw); } catch {}
    return { data, raw };
  } finally {
    if (tmp) try { fs.unlinkSync(tmp); } catch {}
  }
}

function uploadMp3ToRelease(cfg, token, mp3Path, assetName) {
  const base = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}`;
  let rel = curlGhJson('GET', `${base}/releases/tags/${RELEASE_TAG}`, token);
  if (!rel.data?.id) {
    rel = curlGhJson('POST', `${base}/releases`, token, {
      tag_name: RELEASE_TAG,
      name: '睡前破茧电台音频托管',
      body: '自动托管每期 MP3，由 GitHub Actions 镜像至 Pages /audio/ 目录。',
      draft: false,
      prerelease: false,
    });
  }
  const releaseId = rel.data?.id;
  if (!releaseId) throw new Error(`获取/创建 Release 失败: ${rel.raw.slice(0, 200)}`);

  const existing = (rel.data.assets || []).find(a => a.name === assetName);
  if (existing) curlGhJson('DELETE', `${base}/releases/assets/${existing.id}`, token);

  const uploadUrl = `https://uploads.github.com/repos/${cfg.owner}/${cfg.repo}/releases/${releaseId}/assets?name=${encodeURIComponent(assetName)}`;
  const args = [
    '-sS', '-L', '--max-time', '300', '-X', 'POST',
    '-H', `Authorization: Bearer ${token}`,
    '-H', 'Accept: application/vnd.github+json',
    '-H', 'Content-Type: audio/mpeg',
    '-H', 'Expect:',
    '--data-binary', `@${mp3Path}`,
    uploadUrl,
  ];
  if (PROXY_URL) args.splice(2, 0, '-x', PROXY_URL);
  const raw = execFileSync(CURL_BIN, args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  let up = {};
  try { up = JSON.parse(raw); } catch {}
  if (!up.browser_download_url) throw new Error(`上传 MP3 到 Release 失败: ${raw.slice(0, 240)}`);
  return `${cfg.pagesUrl.replace(/\/$/, '')}/audio/${encodeURIComponent(assetName)}`;
}

function putTextFile(cfg, token, repoPath, contentStr, message) {
  const apiUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${repoPath}`;
  const existing = curlGhJson('GET', apiUrl, token);
  const sha = existing.data?.sha;
  const res = curlGhJson('PUT', apiUrl, token, {
    message,
    content: Buffer.from(contentStr, 'utf8').toString('base64'),
    branch: 'main',
    ...(sha ? { sha } : {}),
  });
  if (!res.data?.content) throw new Error(`更新 ${repoPath} 失败: ${res.raw.slice(0, 200)}`);
}

function generateFeedXml(cfg, episodes) {
  const siteUrl = cfg.pagesUrl.replace(/\/$/, '');
  const coverUrl = `${siteUrl}/cover.jpg`;
  const feedUrl = `${siteUrl}/feed.xml`;
  const itemsXml = episodes.map(ep => `    <item>
      <title>${xmlEscape(`${ep.episode}｜${ep.title}`)}</title>
      <guid isPermaLink="false">${xmlEscape(`bedtime-cocoon-${ep.episode}-${ep.date}`)}</guid>
      <pubDate>${new Date(ep.pubDateIso || Date.now()).toUTCString()}</pubDate>
      <description><![CDATA[${ep.shownotesHtml}]]></description>
      <content:encoded><![CDATA[${ep.shownotesHtml}]]></content:encoded>
      <enclosure url="${xmlEscape(ep.audioUrl)}" length="${ep.mp3Bytes}" type="audio/mpeg" />
      <itunes:title>${xmlEscape(`${ep.episode}｜${ep.title}`)}</itunes:title>
      <itunes:subtitle>${xmlEscape((ep.subtitle || '').slice(0, 220))}</itunes:subtitle>
      <itunes:summary>${xmlEscape(ep.subtitle || ep.title)}</itunes:summary>
      <itunes:duration>${fmtItunesDuration(ep.durationSec)}</itunes:duration>
      <itunes:explicit>false</itunes:explicit>
      <itunes:image href="${coverUrl}" />
    </item>`).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
  xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"
  xmlns:content="http://purl.org/rss/1.0/modules/content/"
  xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xmlEscape(cfg.podcastTitle || '睡前破茧电台')}</title>
    <link>${siteUrl}</link>
    <language>zh-cn</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    <atom:link href="${feedUrl}" rel="self" type="application/rss+xml" />
    <description>${xmlEscape(cfg.podcastDesc || '')}</description>
    <itunes:author>${xmlEscape(cfg.author || '睡前破茧电台')}</itunes:author>
    <itunes:summary>${xmlEscape(cfg.podcastDesc || '')}</itunes:summary>
    <itunes:type>episodic</itunes:type>
    <itunes:owner>
      <itunes:name>${xmlEscape(cfg.author || '睡前破茧电台')}</itunes:name>
      <itunes:email>${xmlEscape(cfg.email || 'podcast@example.com')}</itunes:email>
    </itunes:owner>
    <itunes:explicit>false</itunes:explicit>
    <itunes:category text="Society &amp; Culture"><itunes:category text="Philosophy" /></itunes:category>
    <itunes:image href="${coverUrl}" />
    <image><url>${coverUrl}</url><title>${xmlEscape(cfg.podcastTitle || '睡前破茧电台')}</title><link>${siteUrl}</link></image>
${itemsXml}
  </channel>
</rss>
`;
}

function generateIndexHtml(cfg, episodes) {
  const feedUrl = `${cfg.pagesUrl.replace(/\/$/, '')}/feed.xml`;
  const cards = episodes.map(ep => `
    <article class="card">
      <div class="meta">${xmlEscape(ep.episode)} · ${xmlEscape(ep.date)} · ${fmtItunesDuration(ep.durationSec)}</div>
      <h2>${xmlEscape(ep.title)}</h2>
      <p class="sub">${xmlEscape(ep.subtitle || '')}</p>
      <audio controls preload="none" src="${xmlEscape(ep.audioUrl)}"></audio>
    </article>`).join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${xmlEscape(cfg.podcastTitle || '睡前破茧电台')}</title>
<style>
  body{background:#101216;color:#eae4da;font-family:-apple-system,"PingFang SC",sans-serif;margin:0;padding:28px 18px 60px;line-height:1.75}
  .wrap{max-width:720px;margin:0 auto}.hero{display:flex;gap:18px;align-items:center;margin-bottom:24px;padding-bottom:20px;border-bottom:1px solid rgba(255,245,230,.08);flex-wrap:wrap}
  .hero img{width:108px;height:108px;border-radius:14px;object-fit:cover}.rss-box{background:#181c22;border:1px solid rgba(224,169,109,.35);border-radius:10px;padding:12px 14px;margin-bottom:24px;font-size:13px;word-break:break-all}
  .rss-box code{color:#e0a96d}.card{background:#171a20;border:1px solid rgba(255,245,230,.08);border-radius:12px;padding:18px;margin-bottom:16px}
  .meta{font-size:12px;color:#e0a96d;margin-bottom:6px}.card h2{font-size:18px;margin:0 0 8px;color:#f6f0e6}.sub{font-size:13.5px;color:#9c968c;margin:0 0 12px}audio{width:100%}
</style></head>
<body><div class="wrap">
  <div class="hero"><img src="cover.jpg" alt="cover" /><div><h1 style="margin:0 0 6px;font-size:24px">${xmlEscape(cfg.podcastTitle || '睡前破茧电台')}</h1><div style="color:#9c968c;font-size:14px">${xmlEscape(cfg.podcastDesc || '')}</div></div></div>
  <div class="rss-box">📡 <strong>Apple 播客 / 小宇宙 RSS 订阅链接</strong>：<br/><code>${feedUrl}</code></div>
  ${cards}
</div></body></html>`;
}

function main() {
  const manifestFile = process.argv[2];
  const mp3File = process.argv[3];
  if (!manifestFile || !mp3File) {
    console.error('用法: node scripts/publish_podcast_rss.cjs <manifest.json> <episode.mp3>');
    process.exit(1);
  }
  const cfg = JSON.parse(fs.readFileSync(CFG_PATH, 'utf8'));
  const token = (process.env.GITHUB_PODCAST_TOKEN || '').trim();
  if (!token) throw new Error('缺少 GITHUB_PODCAST_TOKEN 环境变量');

  const data = JSON.parse(fs.readFileSync(path.resolve(BASE_DIR, manifestFile), 'utf8'));
  const absMp3 = path.resolve(BASE_DIR, mp3File);
  const mp3Bytes = fs.statSync(absMp3).size;
  const safeName = `${data.episode.replace(/[^a-zA-Z0-9]/g, '')}_${data.date}.mp3`;

  console.log(`1. 上传音频到 GitHub Release (${(mp3Bytes / 1024 / 1024).toFixed(2)} MB)...`);
  const audioUrl = uploadMp3ToRelease(cfg, token, absMp3, safeName);
  console.log('   ✓ Pages 音频直链:', audioUrl);

  const bytesPerSec = data.voiceId && data.voiceId.includes('uranus') ? 8000 : 6000;
  const durationSec = Math.round(mp3Bytes / bytesPerSec);

  let episodes = [];
  if (fs.existsSync(RSS_ITEMS_PATH)) {
    try { episodes = JSON.parse(fs.readFileSync(RSS_ITEMS_PATH, 'utf8')); } catch {}
  }
  const entry = {
    episode: data.episode, date: data.date, title: data.title,
    subtitle: data.subtitle || '', cocoonTag: data.cocoonTag || '',
    mp3Filename: safeName, audioUrl, mp3Bytes, durationSec,
    pubDateIso: new Date().toISOString(), shownotesHtml: buildShownotesHtml(data),
  };
  const idx = episodes.findIndex(e => e.episode === entry.episode);
  if (idx >= 0) episodes[idx] = entry;
  else episodes.unshift(entry);
  fs.writeFileSync(RSS_ITEMS_PATH, JSON.stringify(episodes, null, 2), 'utf8');

  console.log('2. 更新 feed.xml 与 index.html 并触发 GitHub Actions 镜像部署...');
  putTextFile(cfg, token, 'feed.xml', generateFeedXml(cfg, episodes), `Update feed.xml (${data.episode})`);
  putTextFile(cfg, token, 'index.html', generateIndexHtml(cfg, episodes), `Update index.html (${data.episode})`);

  // Also record in episodes_history.json for deduplication
  let hist = [];
  if (fs.existsSync(HISTORY_PATH)) {
    try { hist = JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8')); } catch {}
  }
  if (!hist.some(h => h.episode === data.episode)) {
    hist.push({ episode: data.episode, date: data.date, title: data.title, dimension: data.dimension || 'L3', thinkers: data.thinkers || [] });
    fs.writeFileSync(HISTORY_PATH, JSON.stringify(hist, null, 2), 'utf8');
  }

  console.log(`\n✓ 播客 RSS 已发布！订阅地址: ${cfg.pagesUrl.replace(/\/$/, '')}/feed.xml`);
}

main();
