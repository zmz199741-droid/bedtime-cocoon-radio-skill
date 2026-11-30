const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

const BASE_DIR = process.cwd();
const CONTENT_FILE = process.argv[2] || 'ep01_content.json';
const OUT_PREFIX = process.argv[3] || 'EP01_睡前破茧电台';
const ENGINE = process.argv[4] || (process.env.VOLC_TTS_API_KEY || process.env.VOLC_TTS_KEY_FILE ? 'doubao' : 'edge');
const PREFERRED_VOICE = process.argv[5] || (ENGINE === 'doubao' ? 'zh_male_m191_uranus_bigtts' : 'zh-CN-YunyangNeural');
const FALLBACK_VOICE = 'zh-CN-YunyangNeural';

const CONTENT_PATH = path.resolve(BASE_DIR, CONTENT_FILE);
const AUDIO_SUBDIR = `${OUT_PREFIX}_audio`;
const AUDIO_DIR = path.join(BASE_DIR, AUDIO_SUBDIR);
fs.mkdirSync(AUDIO_DIR, { recursive: true });

function stripId3(buf) {
  if (buf.length > 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    const size =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    if (10 + size < buf.length) return buf.subarray(10 + size);
  }
  return buf;
}

function cleanForTts(text) {
  return String(text || '')
    .replace(/[“”"‘’'「」『』《》【】]/g, '')
    .replace(/——/g, '，')
    .replace(/—/g, '，')
    .replace(/·/g, '，')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getVolcKey() {
  if (process.env.VOLC_TTS_KEY_FILE && fs.existsSync(process.env.VOLC_TTS_KEY_FILE)) {
    return fs.readFileSync(process.env.VOLC_TTS_KEY_FILE, 'utf8').trim();
  }
  return (process.env.VOLC_TTS_API_KEY || '').trim();
}

function synthDoubao(text, speaker = 'zh_male_m191_uranus_bigtts', speechRate = -10) {
  const apiKey = getVolcKey();
  if (!apiKey) return Promise.reject(new Error('Missing VOLC_TTS_API_KEY env var'));
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      user: { uid: 'bedtime-cocoon-radio' },
      req_params: {
        text: text.trim(),
        speaker,
        audio_params: { format: 'mp3', sample_rate: 24000, speech_rate: speechRate },
      },
    });
    const req = https.request('https://openspeech.bytedance.com/api/v3/tts/unidirectional', {
      method: 'POST',
      headers: {
        'X-Api-Key': apiKey,
        'X-Api-Resource-Id': 'seed-tts-2.0',
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', d => raw += d);
      res.on('end', () => {
        try {
          const chunks = [];
          for (const line of raw.split(/\r?\n/)) {
            const s = line.trim();
            if (!s) continue;
            const obj = JSON.parse(s);
            if (obj.code && obj.code !== 0 && obj.code !== 20000000) {
              return reject(new Error('Doubao TTS error: ' + (obj.message || obj.code)));
            }
            if (obj.data) {
              let b = Buffer.from(obj.data, 'base64');
              if (chunks.length > 0) b = stripId3(b);
              chunks.push(b);
            }
          }
          const full = Buffer.concat(chunks);
          if (full.length < 800) return reject(new Error(`Doubao audio too short (${full.length} bytes)`));
          resolve(full);
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function synthChunk(text, cfg) {
  if (cfg.engine === 'doubao') {
    return synthDoubao(text, cfg.voice, cfg.speechRate ?? -10);
  }
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 12000, synthesisTimeoutMs: 60000 });
  try {
    await tts.setMetadata(cfg.voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(cleanForTts(text), { rate: cfg.rate, pitch: cfg.pitch });
    const chunks = [];
    for await (const chunk of audioStream) chunks.push(chunk);
    const buf = Buffer.concat(chunks);
    if (buf.length < 800) throw new Error(`Audio too short (${buf.length} bytes)`);
    return buf;
  } finally {
    try { tts.close(); } catch {}
  }
}

async function probeVoice() {
  if (ENGINE === 'doubao') {
    try {
      const cfg = {
        engine: 'doubao',
        voice: PREFERRED_VOICE,
        speechRate: -10,
        label: `豆包语音 2.0 (${PREFERRED_VOICE})`,
        bytesPerSec: 8000,
      };
      const b = await synthChunk('晚上好，欢迎来到睡前破茧电台。', cfg);
      console.log(`✓ 豆包语音 2.0 探测通过: ${cfg.voice} (${b.length} bytes)`);
      return cfg;
    } catch (e) {
      console.warn(`✗ 豆包 2.0 暂不可用 (${e.message})，自动降级至 Edge Neural TTS...`);
    }
  }
  const configs = [
    { engine: 'edge', voice: PREFERRED_VOICE.startsWith('zh-') ? PREFERRED_VOICE : FALLBACK_VOICE, rate: '-12%', pitch: '-5Hz', label: '微软神经网络深夜男声', bytesPerSec: 6000 },
    { engine: 'edge', voice: FALLBACK_VOICE, rate: '-12%', pitch: '-5Hz', label: '云扬 · 沉稳深夜男声', bytesPerSec: 6000 },
  ];
  for (const cfg of configs) {
    try {
      const b = await synthChunk('晚上好，欢迎来到睡前破茧电台。', cfg);
      console.log(`✓ 音色探测通过: ${cfg.voice} (${b.length} bytes)`);
      return cfg;
    } catch (e) {
      console.warn(`✗ 音色 ${cfg.voice} 不可用 (${e.message})`);
    }
  }
  throw new Error('所有可用 TTS 音色探测均失败');
}

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildHtmlPlayer(data) {
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${escapeHtml(data.episode)} · ${escapeHtml(data.title)}</title>
<style>
  :root { --bg:#101216; --surface:#171a20; --surface-2:#1f232b; --border:rgba(255,244,228,.08); --text:#e9e3d9; --text-dim:#9c968c; --accent:#e0a96d; --accent-soft:rgba(224,169,109,.14); --font-size:17px; }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { background:var(--bg); color:var(--text); font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",serif; line-height:1.9; padding-bottom:136px; }
  .topbar { position:sticky; top:0; z-index:20; backdrop-filter:blur(14px); background:rgba(16,18,22,.86); border-bottom:1px solid var(--border); padding:12px 20px; display:flex; justify-content:space-between; align-items:center; }
  .brand { font-size:12.5px; letter-spacing:.12em; color:var(--accent); font-weight:600; }
  .chip-btn { background:var(--surface-2); color:var(--text-dim); border:1px solid var(--border); border-radius:999px; padding:5px 11px; font-size:12px; cursor:pointer; }
  .container { max-width:720px; margin:0 auto; padding:34px 22px 24px; }
  h1 { font-size:26px; line-height:1.4; margin:12px 0; color:#f7f1e7; }
  .subtitle { font-size:15px; color:var(--text-dim); margin-bottom:16px; }
  .chapter { margin:24px 0; padding:24px; background:var(--surface); border:1px solid var(--border); border-radius:14px; }
  .chapter.active { border-color:rgba(224,169,109,.5); }
  .ch-tag { font-size:12px; color:var(--accent); margin-bottom:6px; }
  .ch-title { font-size:20px; color:#f6f0e6; margin-bottom:12px; }
  .ch-body p { font-size:var(--font-size); margin-bottom:16px; text-align:justify; }
  .dock { position:fixed; left:0; right:0; bottom:0; background:rgba(20,23,29,.95); border-top:1px solid var(--border); padding:12px 18px; }
  .dock-inner { max-width:720px; margin:0 auto; display:flex; flex-direction:column; gap:8px; }
  .controls { display:flex; gap:8px; align-items:center; }
  .btn-main { background:var(--accent); color:#15120d; border:none; border-radius:999px; padding:7px 18px; font-weight:700; cursor:pointer; }
  .btn-sec { background:var(--surface-2); color:var(--text); border:1px solid var(--border); border-radius:999px; padding:6px 11px; font-size:12px; cursor:pointer; }
</style>
</head>
<body>
  <header class="topbar"><div class="brand">BEDTIME COCOON RADIO</div><div><button class="chip-btn" id="sleepBtn">定时: 关</button></div></header>
  <main class="container">
    <div style="font-size:12px;color:var(--accent)">${escapeHtml(data.episode)} · ${escapeHtml(data.date)} · 约 ${data.totalChars} 字 · ${escapeHtml(data.voiceNote)}</div>
    <h1>${escapeHtml(data.title)}</h1>
    <p class="subtitle">${escapeHtml(data.subtitle)}</p>
    <div id="chapters"></div>
  </main>
  <footer class="dock"><div class="dock-inner">
    <div id="nowPlaying" style="font-size:13px">准备就绪</div>
    <input type="range" id="seek" min="0" max="1000" value="0" style="width:100%;accent-color:var(--accent)" />
    <div class="controls">
      <button class="btn-sec" id="prev">上一章</button>
      <button class="btn-main" id="play">播放</button>
      <button class="btn-sec" id="next">下一章</button>
      <span id="time" style="margin-left:auto;font-size:12px;color:var(--text-dim)">00:00 / 00:00</span>
    </div>
  </div></footer>
  <audio id="audio" preload="metadata"></audio>
  <script>
    const DATA=${JSON.stringify(data)}; const audio=document.getElementById('audio');
    const chEl=document.getElementById('chapters'); let idx=0, sleepMode=0, tid=null;
    DATA.chapters.forEach((c,i)=>{ const el=document.createElement('article'); el.className='chapter'; el.id='c-'+i; el.innerHTML='<div class="ch-tag">'+c.tag+'</div><h2 class="ch-title">'+c.title+'</h2><div class="ch-body">'+c.paragraphs.map(p=>'<p>'+p+'</p>').join('')+'</div>'; el.onclick=()=>load(i,true); chEl.appendChild(el); });
    function fmt(s){ if(!isFinite(s))return '00:00'; return String(Math.floor(s/60)).padStart(2,'0')+':'+String(Math.floor(s%60)).padStart(2,'0'); }
    function load(i,go){ idx=Math.max(0,Math.min(DATA.chapters.length-1,i)); audio.src=DATA.chapters[idx].audioFile; document.getElementById('nowPlaying').textContent=DATA.chapters[idx].tag+' · '+DATA.chapters[idx].title; DATA.chapters.forEach((_,k)=>document.getElementById('c-'+k).classList.toggle('active',k===idx)); if(go)audio.play().catch(()=>{}); }
    document.getElementById('play').onclick=()=>audio.paused?audio.play():audio.pause();
    document.getElementById('prev').onclick=()=>load(idx-1,true);
    document.getElementById('next').onclick=()=>load(idx+1,true);
    audio.onplay=()=>document.getElementById('play').textContent='暂停';
    audio.onpause=()=>document.getElementById('play').textContent='播放';
    audio.ontimeupdate=()=>{ if(!audio.duration)return; document.getElementById('seek').value=Math.round(audio.currentTime/audio.duration*1000); document.getElementById('time').textContent=fmt(audio.currentTime)+' / '+fmt(audio.duration); };
    audio.onended=()=>{ if(sleepMode===1){sleepMode=0;return;} if(idx<DATA.chapters.length-1)load(idx+1,true); };
    document.getElementById('seek').oninput=e=>{ if(audio.duration)audio.currentTime=e.target.value/1000*audio.duration; };
    document.getElementById('sleepBtn').onclick=e=>{ if(tid)clearTimeout(tid); sleepMode=(sleepMode+1)%3; e.target.textContent=['定时: 关','定时: 本章完','定时: 30分钟'][sleepMode]; if(sleepMode===2)tid=setTimeout(()=>audio.pause(),1800000); };
    load(0,false);
  </script>
</body>
</html>`;
  fs.writeFileSync(path.join(BASE_DIR, `${OUT_PREFIX}.html`), html, 'utf8');
}

async function main() {
  const data = JSON.parse(fs.readFileSync(CONTENT_PATH, 'utf8'));
  const voiceCfg = await probeVoice();
  data.voiceNote = voiceCfg.label;
  data.voiceId = voiceCfg.voice;

  const fullBuffers = [];
  let totalSec = 0;
  let totalChars = 0;
  const chNums = ['第一部分', '第二部分', '第三部分', '第四部分', '第五部分'];

  for (let i = 0; i < data.chapters.length; i++) {
    const ch = data.chapters[i];
    const cleanTag = ch.tag.replace(/^\d+\s*·\s*/, '');
    const allParas = [`${chNums[i] || ''}，${cleanTag}。${ch.title}。`, ...ch.paragraphs];
    totalChars += allParas.join('').length;

    const batches = [];
    let cur = '';
    for (const p of allParas) {
      if (cur && (cur.length + p.length > 480)) { batches.push(cur); cur = p; }
      else cur = cur ? `${cur} ${p}` : p;
    }
    if (cur) batches.push(cur);

    const chChunks = [];
    for (let b = 0; b < batches.length; b++) {
      let buf = null;
      for (let attempt = 1; attempt <= 4; attempt++) {
        try { buf = await synthChunk(batches[b], voiceCfg); break; }
        catch (err) {
          console.warn(`  [重试 ${attempt}] ${ch.id} b${b}: ${err.message}`);
          await new Promise(r => setTimeout(r, 1500 * attempt));
        }
      }
      if (!buf) throw new Error(`合成失败: ${ch.id} batch ${b}`);
      chChunks.push(chChunks.length > 0 ? stripId3(buf) : buf);
      await new Promise(r => setTimeout(r, 350));
    }

    const chBuf = Buffer.concat(chChunks);
    fs.writeFileSync(path.join(AUDIO_DIR, `${ch.id}.mp3`), chBuf);
    const durSec = Math.round(chBuf.length / voiceCfg.bytesPerSec);
    ch.audioFile = `${AUDIO_SUBDIR}/${ch.id}.mp3`;
    ch.durationSec = durSec;
    ch.durationText = fmtTime(durSec);
    totalSec += durSec;
    fullBuffers.push(fullBuffers.length > 0 ? stripId3(chBuf) : chBuf);
    console.log(`  ✓ ${ch.id} -> ${(chBuf.length / 1024).toFixed(0)} KB, ~${ch.durationText}`);
  }

  const fullBuf = Buffer.concat(fullBuffers);
  fs.writeFileSync(path.join(BASE_DIR, `${OUT_PREFIX}.mp3`), fullBuf);
  data.totalDurationSec = totalSec;
  data.totalDurationText = fmtTime(totalSec);
  data.totalChars = totalChars;
  fs.writeFileSync(path.join(BASE_DIR, `${OUT_PREFIX}_manifest.json`), JSON.stringify(data, null, 2), 'utf8');
  buildHtmlPlayer(data);
  console.log(`\n✓ 合成完成！总字数: ${totalChars} | 大小: ${(fullBuf.length / 1024 / 1024).toFixed(2)} MB`);
}

main().catch(err => { console.error('出错:', err.message); process.exit(1); });
