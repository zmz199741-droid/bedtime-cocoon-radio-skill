# 🌙 睡前破茧个人电台（Bedtime Cocoon Radio Skill）

把「打破信息茧房」变成每晚 22:30 准时送达手机的 **25~30 分钟深度长文 + 深夜男声播客**。

这是一个可直接交给 **Claude Code / Codex / Antigravity / T3 Code / Cursor / OpenClaw** 等 AI Agent 使用的标准化 **Skill**。任何人克隆或把本仓库发给你的大模型，就能在 10 分钟内为自己搭起一套全自动运转的私人播客电台。

---

## 核心特性

- **本机隐私优先的茧房诊断**：只读分析本机 Chrome / Edge 浏览记录与本地大模型会话，脱敏提取你的“高频过载区”与“认知盲区”，原始隐私绝不上云。
- **L1 / L2 / L3 破茧距离 + 相似度一票否决**：强制避开你白天过载的领域（如工作行业、AI 工具、电竞、美食等），按 **哲学 / 人类学 / 伦理学 / 微观史 / 他者心智 / 美学建筑** 六大盲区轮换，自动去重。
- **双引擎深夜播客语音合成**：
  - 支持 **火山引擎豆包语音合成 2.0**（`seed-tts-2.0`，推荐 `zh_male_m191_uranus_bigtts` 沉稳磁性深夜男声）；
  - 内置免费零配置的 **Microsoft Edge Neural TTS** 自动兜底。
- **零服务器费用的 iOS 级播客托管**：
  - 大体积 MP3 托管在 **GitHub Releases**（零仓库膨胀）；
  - **GitHub Actions** 在机房内毫秒级镜像至 **GitHub Pages `/audio/`**，严格返回 `Content-Type: audio/mp3` + `Accept-Ranges: bytes`；
  - 完美兼容 **iPhone Apple 播客**、**Overcast**、**Pocket Casts** 与 **小宇宙播客工作室 RSS 导入**，躺床上锁屏闭眼听 + Shownotes 完整文稿。
- **可选飞书双发**：附带 `lark-cli` 飞书云文档发布脚本（自动在文档末尾嵌入内置音频播放器并推送私聊通知）。

---

## 怎么让你的 AI 直接帮你建台？

把本仓库地址发给你的 AI 编程助手（或把本仓库放到你的 `~/.agents/skills/bedtime-cocoon-radio` 目录），然后直接对它说：

> 「请阅读 `bedtime-cocoon-radio-skill` 里的 `SKILL.md`，先分析我的本机浏览记录和大模型对话，帮我诊断信息茧房，然后一步步帮我搭建属于我自己的每晚睡前破茧电台（GitHub Pages 播客 RSS + 定时任务）。」

---

## 目录结构

```text
bedtime-cocoon-radio-skill/
├── SKILL.md                           # AI Agent 端到端执行 SOP（核心技能说明）
├── README.md                          # 项目总览与使用指南
├── package.json                       # 最小 Node.js 依赖（需 Node >= 22.5）
├── scripts/
│   ├── collect_cocoon_profile.mjs     # 本地脱敏茧房画像采集与六大 L3 盲区轮换
│   ├── build_episode.cjs              # 豆包 2.0 / Edge TTS 语音合成 + 暗夜 HTML 播放器
│   ├── setup_github_podcast.cjs       # 一键创建 GitHub 播客仓库、封面与 Pages Actions
│   ├── publish_podcast_rss.cjs        # 上传 MP3 到 Release + 更新 feed.xml 触发镜像
│   └── publish_to_feishu.cjs          # 可选：发布到飞书云文档（内置音频播放器）+ 私聊
└── templates/
    ├── deploy-podcast.yml             # GitHub Actions 镜像工作流（解决 iOS AVPlayer 拒播）
    ├── episode_content.example.json   # 五章深度文稿 JSON 模板
    └── scheduled_prompt.md            # 每晚定时任务可直接复用的 Prompt 模板
```

---

## 环境变量说明（绝不硬编码进代码）

| 变量名 | 用途 | 是否必填 |
| :--- | :--- | :--- |
| `GITHUB_PODCAST_TOKEN` | GitHub Classic PAT（勾选 `repo` + `workflow`） | 必填（用于自动建台与每晚更新 RSS） |
| `VOLC_TTS_API_KEY` | 火山引擎豆包语音合成 2.0 `X-Api-Key` | 推荐（不填可改用免费 `edge` 引擎） |
| `HTTPS_PROXY` | 代理地址（如 `http://127.0.0.1:7897`） | 可选（国内网络上传 GitHub 时建议设置） |
