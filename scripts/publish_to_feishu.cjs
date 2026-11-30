const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BASE_DIR = process.cwd();
const CFG_PATH = path.join(BASE_DIR, 'feishu_config.json');
const LARK_JS = path.join(BASE_DIR, 'node_modules', '@larksuite', 'cli', 'scripts', 'run.js');

function runLark(args, profile) {
  const fullArgs = fs.existsSync(LARK_JS) ? [LARK_JS] : [];
  const bin = fs.existsSync(LARK_JS) ? process.execPath : 'lark-cli';
  if (profile) fullArgs.push('--profile', profile);
  fullArgs.push(...args);
  return execFileSync(bin, fullArgs, {
    cwd: BASE_DIR,
    encoding: 'utf8',
    env: { ...process.env, LARKSUITE_CLI_NO_UPDATE_NOTIFIER: '1', LARKSUITE_CLI_NO_SKILLS_NOTIFIER: '1' },
    maxBuffer: 20 * 1024 * 1024,
  }).trim();
}

function buildDocMarkdown(data) {
  const lines = [
    `> **${data.episode} · ${data.date}** ｜ 约 ${data.totalChars || ''} 字 ｜ ${data.voiceNote || ''}`,
    `> **破茧维度**：${data.cocoonTag || 'L3 深度世界观撞击'}`,
    '', data.subtitle || '', '', '---', '',
  ];
  for (const ch of data.chapters || []) {
    lines.push(`## ${ch.tag} · ${ch.title}`);
    if (ch.summary) lines.push(`> ${ch.summary}`, '');
    for (const p of ch.paragraphs || []) lines.push(p, '');
    lines.push('---', '');
  }
  lines.push('### 🎧 本期完整睡前音频', '点击下方内置音频播放器即可直接收听。晚安。');
  return lines.join('\n');
}

function main() {
  const manifestFile = process.argv[2];
  const mp3File = process.argv[3];
  if (!manifestFile || !fs.existsSync(CFG_PATH)) {
    console.error('用法: node scripts/publish_to_feishu.cjs <manifest.json> [episode.mp3]（需先配置 feishu_config.json）');
    process.exit(1);
  }
  const cfg = JSON.parse(fs.readFileSync(CFG_PATH, 'utf8'));
  const data = JSON.parse(fs.readFileSync(path.resolve(BASE_DIR, manifestFile), 'utf8'));
  const mdFile = '.tmp_feishu_doc.md';
  fs.writeFileSync(path.join(BASE_DIR, mdFile), buildDocMarkdown(data), 'utf8');

  const createArgs = ['docs', '+create', '--as', 'user', '--title', `${data.episode}｜${data.date}｜${data.title}`, '--doc-format', 'markdown', '--content', `@${mdFile}`];
  if (cfg.folderToken) createArgs.push('--parent-token', cfg.folderToken);

  const out = runLark(createArgs, cfg.profile);
  const parsed = JSON.parse(out);
  const d = parsed.data?.document || parsed.data || parsed;
  const docToken = d.document_id || d.doc_token || '';
  const docUrl = d.url || '';

  if (docToken && mp3File && fs.existsSync(path.resolve(BASE_DIR, mp3File))) {
    runLark(['docs', '+media-insert', '--as', 'user', '--doc', docToken, '--type', 'file', '--file-view', 'preview', '--file', path.resolve(BASE_DIR, mp3File), '--json'], cfg.profile);
  }
  if (cfg.userOpenId && docUrl) {
    const msg = `🌙 今晚的睡前破茧电台已送达（${data.episode}）：${data.title}\n📖 图文+音频：${docUrl}`;
    runLark(['im', '+messages-send', '--as', 'bot', '--user-id', cfg.userOpenId, '--text', msg, '--json'], cfg.profile);
  }
  console.log('✓ 飞书发布完成:', docUrl);
}

main();
