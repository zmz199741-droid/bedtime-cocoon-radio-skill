const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BASE_DIR = process.cwd();
const PROXY_URL = (process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '').trim();

function getArg(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return (i >= 0 && process.argv[i + 1]) ? process.argv[i + 1] : fallback;
}

function curlGh(method, url, token, bodyObj) {
  const args = ['-sS', '-X', method, '-H', `Authorization: Bearer ${token}`, '-H', 'Accept: application/vnd.github+json', '-H', 'X-GitHub-Api-Version: 2022-11-28', '-H', 'User-Agent: bedtime-cocoon-radio-skill'];
  if (PROXY_URL) args.push('-x', PROXY_URL);
  let tmp = null;
  if (bodyObj) {
    tmp = path.join(BASE_DIR, '.tmp_setup_gh.json');
    fs.writeFileSync(tmp, JSON.stringify(bodyObj), 'utf8');
    args.push('-H', 'Content-Type: application/json', '--data-binary', `@${tmp}`);
  }
  args.push(url);
  try {
    const raw = execFileSync('curl.exe' && process.platform === 'win32' ? 'curl.exe' : 'curl', args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
    let data = {};
    try { data = JSON.parse(raw); } catch {}
    return { data, raw };
  } finally {
    if (tmp) try { fs.unlinkSync(tmp); } catch {}
  }
}

function putFile(owner, repo, token, repoPath, contentBuf, message) {
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${repoPath}`;
  const existing = curlGh('GET', url, token);
  const sha = existing.data?.sha;
  const res = curlGh('PUT', url, token, {
    message,
    content: contentBuf.toString('base64'),
    branch: 'main',
    ...(sha ? { sha } : {}),
  });
  if (!res.data?.content) throw new Error(`上传 ${repoPath} 失败: ${res.raw.slice(0, 220)}`);
}

function main() {
  const token = (process.env.GITHUB_PODCAST_TOKEN || '').trim();
  if (!token) throw new Error('请先设置环境变量 GITHUB_PODCAST_TOKEN (勾选 repo 与 workflow 权限)');

  const repoName = getArg('--repo', 'bedtime-cocoon-radio');
  const podcastTitle = getArg('--title', '睡前破茧电台');
  const podcastDesc = getArg('--desc', '每晚 22:30，彻底离开白天的工具与信息流，用半小时哲学、人类学、微观史与他者心智，完成一次温和的世界观撞击。');

  const me = curlGh('GET', 'https://api.github.com/user', token);
  const owner = me.data?.login;
  if (!owner) throw new Error(`GitHub 认证失败: ${me.raw.slice(0, 200)}`);
  const email = me.data.email || `${owner}@users.noreply.github.com`;
  console.log('✓ GitHub 用户:', owner);

  const created = curlGh('POST', 'https://api.github.com/user/repos', token, {
    name: repoName,
    description: `${podcastTitle} · 个人播客 RSS 与音频托管`,
    private: false,
    auto_init: true,
  });
  if (created.data?.html_url) console.log('✓ 仓库已创建:', created.data.html_url);
  else console.log('✓ 复用已有仓库:', `https://github.com/${owner}/${repoName}`);

  // Upload workflow template
  const wfPath = path.resolve(__dirname, '..', 'templates', 'deploy-podcast.yml');
  putFile(owner, repoName, token, '.github/workflows/deploy-podcast.yml', fs.readFileSync(wfPath), 'Add podcast Pages deploy workflow');
  putFile(owner, repoName, token, '.nojekyll', Buffer.from(''), 'Add .nojekyll');

  // Upload cover.jpg if user placed one in BASE_DIR
  const localCover = path.join(BASE_DIR, 'cover.jpg');
  if (fs.existsSync(localCover)) {
    putFile(owner, repoName, token, 'cover.jpg', fs.readFileSync(localCover), 'Add podcast cover.jpg');
    console.log('✓ 已上传本地 cover.jpg');
  } else {
    console.log('提示: 请在项目根目录放一张 1400x1400 的 cover.jpg 后重新运行，或用脚本生成封面。');
  }

  // Enable GitHub Pages in workflow mode
  curlGh('POST', `https://api.github.com/repos/${owner}/${repoName}/pages`, token, { build_type: 'workflow' });
  curlGh('PUT', `https://api.github.com/repos/${owner}/${repoName}/pages`, token, { build_type: 'workflow' });

  const pagesUrl = `https://${owner}.github.io/${repoName}/`;
  const cfg = {
    owner,
    repo: repoName,
    email,
    pagesUrl,
    feedUrl: `${pagesUrl}feed.xml`,
    podcastTitle,
    author: podcastTitle,
    podcastDesc,
  };
  fs.writeFileSync(path.join(BASE_DIR, 'podcast_config.json'), JSON.stringify(cfg, null, 2), 'utf8');
  console.log('\n✓ 建台完成！');
  console.log('  📡 专属 RSS 订阅地址:', cfg.feedUrl);
  console.log('  🌐 暗夜网页播放页:', cfg.pagesUrl);
}

main();
