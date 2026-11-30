<div align="center">

<img src="assets/logo.svg" width="84" height="84" alt="Antigravity Pet Logo" />

# Antigravity Pet

**面向 Google Antigravity 的 Codex 同款无边框透明悬浮桌宠、多 Session 状态提醒与多 Agent 像素伴宠插件。**

[![Version](https://img.shields.io/badge/version-0.3.7-3b82f6.svg)](plugin.json)
[![Platform](https://img.shields.io/badge/Antigravity-官方插件架构-10b981.svg)](plugin.json)
[![Zero Patch](https://img.shields.io/badge/客户端魔改-零补丁-8b5cf6.svg)](#项目架构)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b.svg)](LICENSE)

**[English](./README.md)** | 简体中文

</div>

---

## ✨ 核心特性

- **🪟 Codex 同款无边框透明悬浮模式（macOS 原生）**
  - 一键弹出基于 macOS 原生 `NSPanel` + `WKWebView` 的全透明无边框悬浮宠（仅约 150KB 原生二进制，零第三方依赖）。
  - **智能空白点击穿透**：角色周围透明区域完全穿透鼠标点击，不遮挡 Antigravity 输入框与按钮；按住角色可顺滑拖拽到任意边角，跨多显示器自动吸附跟随 Antigravity 窗口，窗口被遮挡时自动隐身（也可切为全桌面常驻）。
  - **全局 16 方向鼠标视线追踪**：无需申请辅助功能或录屏权限，写代码移动光标时宠物实时转头看向你的鼠标。
- **📊 Codex 同款横幅堆叠与展开 + 底部三功能胶囊 `[ ✎ | ılı | ∧ ]`**
  - 接入官方 `ConversationService` 与生命周期 Hooks，宠物头顶悬浮 Codex 同款大圆角横幅（首行会话标题 + 次行实时动作，多会话自动层叠露出后方卡片与 `+N` 计数），脚底配备 `[ ✎ 快捷回复 | ılı 实时律动跳转 | ∧ 展开堆叠 ]` 三功能磨砂胶囊。
  - **主动状态提醒**：任意后台会话执行完成、等待确认（`ask_question`）、报错或启动新子 Agent 时，自动置顶推送到横幅堆叠首张，配合宠物动画与可选轻柔提示音。
  - **扇形展开、原地快捷回复与 `<5ms` 跳转**：点击堆叠横幅或 `∧` 向上扇形展开独立悬浮会话卡片，支持 `<5ms` 本地 SSE 桥接一键跳转到任意主会话或子 Agent 对话，也支持卡片内 Codex 圆角输入栏 + 中文拼音输入法 + 快捷短语直接跨会话回复。
- **🎨 无缝兼容 Codex Pets（v1 & v2）**
  - 自动扫描 `~/.codex/pets/*/pet.json` 与 `spritesheet.webp`/`.png`（兼容 `8×9` v1 与 `8×11` v2 `192×208` 网格），自动检测非空帧数与 v2 16 方向视线帧。
- **🐾 4 只内置原创像素宠、可视化实时图鉴与多 Agent 伴宠**
  - 内置 **麻薯猫（Mochi）**、**小比波（Bibo）**、**小柴柴（Kuro）**、**皮普企鹅（Pip）** 与 4 套氛围舞台（极简 Studio / 书桌 / 樱花 / 夜空），配备 2 列实时 `<canvas>` 宠物图鉴网格与 macOS 原生 SF Symbols 右键菜单；当前会话的子 Agent / Swarm 会化身迷你伴宠站在两侧，点击即可定位跳转。
- **🥚 `/hatch-pet` AI 现场孵宠技能**
  - 在对话框或衣柜抽屉中描述想要的角色，自动调用生图并打包为 Codex 兼容透明精灵表与 `pet.json`。
- **🛡️ 100% 官方插件规范（零宿主补丁）**
  - 仅使用官方 `plugin.json`、只读 `hooks.json`（刻意不挂 `PreToolUse`，绝不干扰工具审批流）、`sidecars/pet` 与 `skills/hatch-pet`，客户端升级永不失效。

---

## 🚀 安装与使用

### 方式一：通过 Antigravity CLI 一键安装

```bash
agy plugin install https://github.com/RZRZ-Q/antigravity-pet
```

### 方式二：Git 克隆并软链安装（支持热重载）

克隆仓库并软链到 Antigravity 全局插件目录（无需重启客户端，秒级自动热加载）：

```bash
git clone https://github.com/RZRZ-Q/antigravity-pet.git
mkdir -p ~/.gemini/config/plugins
ln -sfn "$(pwd)/antigravity-pet" ~/.gemini/config/plugins/antigravity-pet
```

### 快速上手
1. 在 Antigravity 右侧辅窗点击 **`+`**，打开 **Pet** 面板；
2. 点击面板顶栏的 **`悬浮`** 按钮，即可弹出无边框透明悬浮宠（弹出后可直接关闭右侧栏，后台会自动保留跳转桥接）；
3. **点击宠物头顶堆叠横幅或脚底 `∧`** 向上展开多会话悬浮卡片（点击卡片直跳会话，点 `✎` 原地打字快捷回复）；**右键点击宠物** 呼出 macOS 原生 SF Symbols 菜单（切换伙伴、调尺寸、切换贴窗/常驻、投喂零食）。

> **环境要求**：Node.js 20+；macOS 首次开启悬浮模式会自动调用系统 `swiftc`（Xcode Command Line Tools）编译原生浮窗；使用 `/hatch-pet` 打包精灵表需 Python 3 + `Pillow`（`pip install pillow`）。

---

## 🏗️ 项目架构

```text
antigravity-pet/
├── plugin.json                     # 官方插件清单
├── hooks.json                      # 只读生命周期 Hooks（SessionStart / PreInvocation / PostToolUse / Stop）
├── hooks/record-event.mjs          # <15ms 零依赖事件记录器 -> PLUGIN_DATA/hook_state.json
├── sidecars/pet/
│   ├── sidecar.json                # 官方侧边辅窗 Web UI 配置
│   ├── main.mjs                    # 本地服务：Codex 扫描、ConversationService 多会话、提醒检测、SSE 桥接
│   └── public/                     # 原生 HiDPI Canvas 引擎、Codex v1/v2 渲染器、多会话快捷回复浮层
├── native/macos/PetOverlay.swift   # macOS 原生无边框透明 NSPanel + WKWebView + 中文输入法焦点桥接
├── skills/hatch-pet/               # /hatch-pet AI 孵宠技能与 Pillow 透明精灵表打包脚本
├── scripts/floating-pet.mjs        # 独立命令行悬浮宠启动器
└── test/smoke.mjs                  # Hook 合约 + Sidecar HTTP/鉴权 + Codex 发现 + 持久化冒烟测试
```

---

## 🧪 本地测试

```bash
node test/smoke.mjs
```

---

## 📄 开源协议

[MIT](./LICENSE) © RZRZ-Q
