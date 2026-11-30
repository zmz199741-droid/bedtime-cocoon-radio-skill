---
name: bedtime-cocoon-radio
description: 帮任何人一键搭建属于自己的「睡前半小时破茧个人电台」：分析本机浏览器与大模型记录诊断信息茧房 → 设定 L1/L2/L3 破茧距离与相似度一票否决 → 每晚自动撰写深度长文并合成深夜播客音频（豆包语音 2.0 / Edge TTS 免费兜底）→ 通过 GitHub Releases + Actions + GitHub Pages 自动生成标准播客 RSS（Apple 播客 / 小宇宙直接订阅锁屏听）并可选同步飞书云文档。
---

# Bedtime Cocoon Radio（睡前破茧个人电台 Skill）

当用户想搭建一个**「打破个人信息茧房、每晚睡前自动生成文本 + 音频并推送到手机播客（Apple 播客 / 小宇宙）或飞书」**的个人电台时，严格按本 Skill 的 6 步流程执行。

---

## 核心原则

1. **隐私不出本机**：浏览记录、B 站历史、大模型聊天记录只在用户本机做脱敏聚合，生成主题权重与黑名单，**绝不把原始 URL 或私密聊天内容写入公开播客文稿或 GitHub 仓库**。
2. **真正的破茧（一票否决 + L1/L2/L3 档位）**：
   - `L1（微破茧）`：从用户兴趣边缘延伸（容易听，但破茧感弱）。
   - `L2（跨界陌生域）`：脱离日常工作与高频娱乐，进入微观历史、生命科学、艺术建筑等陌生领域。
   - `L3（深度世界观撞击，推荐）`：彻底避开用户高频领域，按 6 大盲区轮换——**哲学与存在主义、人类学与非现代文明、伦理学与道德困境、微观史与文明暗流、意识之谜与他者心智、美学/建筑/古典音乐**。
   - **硬约束**：选题必须对用户高频茧房标签（工作行业、常刷短视频分区、常用工具）执行一票否决，且不得与 `episodes_history.json` 中的往期主题或核心思想家重复。
3. **iOS / 播客 App 播放兼容铁律**：
   - **切勿直接把 GitHub Releases 下载链接写进 RSS `<enclosure>`**（GitHub Releases 返回 `application/octet-stream` + `Content-Disposition: attachment`，iPhone Apple Podcasts AVPlayer 会直接报错「无法在此设备上播放此单集」）。
   - 必须采用 **「MP3 上传 GitHub Releases → GitHub Actions 在机房内镜像到 GitHub Pages `/audio/` → RSS 指向 Pages 同域链接」** 架构，保证返回 `HTTP 200` + `Content-Type: audio/mp3` + `Accept-Ranges: bytes`，且零仓库膨胀。

---

## 端到端搭建流程（6 步）

### 第 1 步：初始化工作区与依赖
在用户指定的项目目录（如 `./bedtime-cocoon-radio`）拷贝本 Skill 的 `scripts/` 与 `templates/`，安装最小依赖：
```bash
npm install
```
> 需要 Node.js >= 22.5（内置 `node:sqlite` 读取 Chrome/Edge 历史库），Windows/macOS/Linux 均适用。

### 第 2 步：信息茧房诊断与个人画像（含「强制反问」补全 B 面）
1. 运行本地脱敏采集脚本（自动只读复制本机 Chrome / Edge 历史 + `.codex/session_index.jsonl`，不锁浏览器）：
   ```bash
   node scripts/collect_cocoon_profile.mjs
   ```
2. **【强制反问节点 1 · 追问用户的“B 面”内容平台】**：
   - 绝大多数人的电脑浏览器只反映“A 面（工作/效率工具）”，真正暴露个人多巴胺偏好与熬夜习惯的“B 面”藏在手机端账号的云端历史里。
   - 读完本机记录后，**必须主动反问用户**（不要直接下定论）：
     > 「我刚看了你这台电脑的浏览与本地 AI 记录，发现大部分偏工作和工具，这大概率只是你的“A 面”。为了不把你的画像看偏，你平时休息或睡前刷得最多的内容平台是哪几个？能不能发我一个入口链接——比如 **B 站历史记录（`https://www.bilibili.com/history`）**、**YouTube 观看历史**、**知乎/豆瓣主页**、或者 **ChatGPT / Claude / 豆包导出的聊天记录**？如果支持网页登录，我可以直接在预览浏览器里打开让你扫码拉取近几百条记录，把你的 A/B 面拼完整！」
   - 若用户提供了 B 站等历史页链接：使用浏览器工具打开该页，引导用户扫码登录后，分页拉取近 200~500 条历史记录（标题、UP 主、分区、观看时段、完播率），与本机数据合并分析。
3. **【强制反问节点 2 · 逐项对齐建台偏好（一次只问 1~2 个关键决策）】**：
   - 向用户直观展示 **A 面（工作/工具）+ B 面（视频/娱乐/深夜刷屏高峰）的二元茧房诊断** 后，主动反问确认 4 个关键决策：
     1. **破茧距离档位**：`L1 兴趣边缘微破茧` / `L2 跨界陌生域` / `L3 全部拉满世界观撞击（推荐）`？
     2. **声音风格**：偏清亮、沉稳纪录片、还是低缓深夜电台男/女声？用 **豆包语音 2.0** 还是免费 **Edge TTS**？
     3. **睡前接收渠道**：**GitHub Pages 播客 RSS（Apple 播客 / 小宇宙直接锁屏听，推荐）**、**飞书云文档**、还是**两者双发**？
     4. **推送时间与时长**：默认每晚 **22:10** 启动制作（**22:30** 准时送达），每期 **25~30 分钟**，是否贴合你的作息？

> **【强制反问节点 3 · 首期样片后的“真伪破茧”校准】**：
> 发完第 1 期样片后，不要直接默认成功，**必须反问用户一句**：
> 「听完这期样片后，请直接告诉我两个体感：① 声音语速适合深夜听吗？② **这期内容有没有让你觉得“其实还在我的信息茧房里”？** 如果还太近、太像你平时算法会推的风格，我马上收紧黑名单并把选题拉到更远的 L3 维度。」

### 第 3 步：一键搭建 GitHub Pages 私人播客台
1. 引导用户生成一个 GitHub Personal Access Token（classic，勾选 `repo` 与 `workflow` 权限），存入本机环境变量 `GITHUB_PODCAST_TOKEN`（**绝不写入代码或提交到 Git**）。
2. 运行建台脚本，自动创建仓库、生成 `1400×1400` 标准播客封面、开启 GitHub Pages（workflow 模式）并部署 `templates/deploy-podcast.yml`：
   ```bash
   node scripts/setup_github_podcast.cjs --repo bedtime-cocoon-radio --title "睡前破茧电台"
   ```
3. 建台完成后会输出 `podcast_config.json` 与专属 RSS 地址：
   `https://<github-username>.github.io/<repo>/feed.xml`

### 第 4 步：撰写单期深度文稿与合成深夜音频
1. 参考 `templates/episode_content.example.json` 生成 `<EPxx>_content.json`（推荐 5 章结构，约 6,500–8,500 字，对应 23–30 分钟慢速播客）：
   - `ch1` 深夜频道切换（~600 字，不含私密个人细节）
   - `ch2` 异质世界/历史现场（~2,000 字）
   - `ch3` 深层思想脉络（~2,000 字）
   - `ch4` 世界观撞击与反共识追问（~1,600 字）
   - `ch5` 睡前降噪与留白（~800 字，语速放缓，留 1 个开放问题，晚安收尾）
2. 合成音频并生成本地暗夜护眼 HTML 播放器：
   - **豆包语音 2.0（推荐，播客级呼吸感）**：需设置环境变量 `VOLC_TTS_API_KEY`（火山引擎 `seed-tts-2.0`），推荐深夜男声 `zh_male_m191_uranus_bigtts`（`speech_rate: -10`）：
     ```bash
     node scripts/build_episode.cjs ep01_content.json EP01_标题 doubao zh_male_m191_uranus_bigtts
     ```
   - **免费零配置兜底（Microsoft Edge Neural TTS）**：
     ```bash
     node scripts/build_episode.cjs ep01_content.json EP01_标题 edge zh-CN-YunyangNeural
     ```

### 第 5 步：发布到播客 RSS（与可选飞书云文档）
1. 推送到 GitHub Releases + 自动更新 `feed.xml` + 触发 GitHub Actions 镜像音频到 Pages `/audio/`：
   ```bash
   node scripts/publish_podcast_rss.cjs EP01_标题_manifest.json EP01_标题.mp3
   ```
   > 若国内直连 GitHub 较慢，可设置 `HTTPS_PROXY=http://127.0.0.1:7897`（脚本会自动透传给 `curl`）。
2. （可选）若用户已配置飞书 `lark-cli` 与 `feishu_config.json`，可同步发布为飞书云文档（文末嵌入内置音频播放器）并发送私聊通知：
   ```bash
   node scripts/publish_to_feishu.cjs EP01_标题_manifest.json EP01_标题.mp3
   ```
3. **指导用户订阅收听**：
   - **Apple 播客（iPhone/Mac，零审核、秒刷）**：资料库 → 右上角 `…` →「通过 URL 关注节目」→ 粘贴 `feed.xml`。
   - **小宇宙 App**：登录 [小宇宙播客工作室](https://podcaster.xiaoyuzhoufm.com/) → 选「导入已有播客 / 绑定 RSS」→ 粘贴 `feed.xml` 完成一次性建台审核后即可在小宇宙搜节目名订阅。

### 第 6 步：配置每晚自动定时任务
使用当前 Agent 平台的定时任务能力（如 T3 Code `schedule_task` / 系统 cron / Grok Bot Routine），按 `templates/scheduled_prompt.md` 配置每晚 **22:10** 自动执行（22:25–22:30 准时送达手机播客）。
