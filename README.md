# RHH Emerald Map Studio · 绿宝石 RHH 拓展版网页一体化改版工作室

在线直达（手机 Android Chrome / 电脑浏览器即开即用）：
👉 **https://bingt8660-hub.github.io/pokeemerald-rhh-studio/**

基于 `rh-hideout/pokeemerald-expansion`（绿宝石 RHH 拓展版）构建的纯网页 GBA 宝可梦一体化改版工作台，彻底打通 **「秒级内存实机试玩 + 私有反编译仓库合体云编译」** 双向闭环：

- **地图与图块全能编辑器（带原子多步撤销/重做）**：直接读写 518 张丰缘地图、75 套图块集（Smol + LZ77 双内核）、跨图块集框选导入、外部 PNG / 内置像素素材包自动切块量化导入、碰撞墙/海拔/边界块/地图缩放与连接编辑。
- **选中 NPC 删除 & 直连反编译脚本源码编辑器**：点选任意 NPC 即可查看其真实反编译符号名（`local_id` / `script` / `flag`）、一键安全删除（自动扫描 `scripts.inc` 中对 `local_id` 的剧情引用并预警）、以及内嵌编辑 `data/maps/<地图名>/scripts.inc`（支持中文快捷积木一键插入对话、赠送 1~9 世代宝可梦、送道具、回复体力、训练家对战与 Flag 开关）。
- **道路 / 区域野生精灵编辑器（`🌿 野生精灵`）**：支持草丛 / 冲浪水面 / 碎岩 / 三档钓竿遇敌槽编辑，内置 1~9 世代 1,573 种宝可梦中文搜索；支持给原版无野怪的城镇（如未白镇）一键启用新草丛遇敌表，实时热修内存 ROM（1 秒进草丛实测）并同步持久化至 `src/data/wild_encounters.json`。
- **反编译合体工程中心（彻底终结“改源码丢地图”）**：一键勾选开启 **心金魂银式精灵跟随 (`OW_FOLLOWERS_ENABLED`)**、**DPPt NPC 同伴跟随**等反编译开关，在线管理 `src/custom_systems/` 自定义 C 新系统，一键将地图/图块/脚本/野生精灵/C源码合体推送到私有反编译仓库并触发 GitHub Actions ARM GCC 全量编译，编译后一键热载入新 ROM 与全新符号表继续编辑！
- **原版底座保护与恢复**：内置纯净 32MB RHH 原版底座本地安全副本（0.2 秒离线秒恢复）及一键下载 `pokeemerald-rhh-base.gba` 到本地，搭配内置单线程 `mGBA` WebAssembly 实机试玩。
