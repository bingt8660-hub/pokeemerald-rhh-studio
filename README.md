# RHH Emerald Map Studio · 绿宝石 RHH 拓展版网页地图改版引擎

在线直达（手机 Android Chrome / 电脑浏览器即开即用）：
👉 **https://bingt8660-hub.github.io/pokeemerald-rhh-studio/**

基于 `rh-hideout/pokeemerald-expansion`（绿宝石 RHH 拓展版）构建的纯网页 GBA 宝可梦二进制地图与图块改版工作台：

- **直接读写 32MB `.gba` ROM**：内置预编译 `pokeemerald-expansion` 基底 ROM（支持 IndexedDB 缓存秒开），同时支持随时读取本地 `.gba` ROM 文件并无损回写全部 518 张丰缘地图、75 套图块集（Smol + LZ77 双解压内核）、NPC 真实像素行走图、传送点与地图连接。
- **原子级多步撤销 / 重做 (`Undo / Redo`)**：支持画笔连续笔触、油漆桶填充、矩形铺设、跨图块集导入、PNG 自定义图块导入、事件拖拽与地图缩放的完整多步撤销与重做，并带有手机双指缩放防误触自动回滚保护。
- **导入其他地图块与外部 PNG 图块**：
  1. **跨图块集导入**：从 ROM 内任意其他城镇/室内图块集框选建筑或装饰（自动分配空闲副调色板槽位 `#6..#12` 或感知色彩重映射，8×8 4bpp 瓦片自动去重与水平/垂直翻转复用）。
  2. **外部 PNG / 内置像素包导入 (Web Porytiles)**：上传任意 PNG 素材或一键选用内置像素包，自动量化为 GBA BGR555 15色+透明色、自动切分 8×8 瓦片并垫底草地。
- **内置 mGBA WebAssembly 真机实测**：一键在网页内启动单线程 `mGBA` 核心试玩刚修改的 32MB ROM（支持触屏手柄、`Select` 标题快进开档与 `R+Start` RHH 调试瞬移菜单）。
