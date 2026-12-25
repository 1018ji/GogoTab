# GogoTab · 标签页收纳

<img src="icons/icon128.png" width="88" height="88" alt="GogoTab 图标" />

GogoTab 是一个用原生 JavaScript（ES Modules）、HTML 和 CSS 编写的 Chrome 扩展（Manifest V3），无需构建步骤。它把当前标签页或窗口收进本地分组列表，关掉网页释放内存；之后可以按分组、按标签页恢复，并支持搜索、固定、锁定、编辑标题和网址、拖动整理、回收站、备份导入导出以及 WebDAV 自动备份。

- **环境**：Chrome 111 及以上
- **数据**：默认只保存在本机 `chrome.storage.local`
- **许可**：源码公开、禁止商业使用的 [PolyForm Noncommercial 1.0.0](LICENSE)

<!-- VERSION_START -->
当前版本：[`v1.20261225.1b0c770`](https://github.com/1018ji/GogoTab/commit/1b0c770a5b79de3beec1641e3939a87b1073f4dc) · [下载最新版](https://github.com/1018ji/GogoTab/releases/latest) · [本次发布](https://github.com/1018ji/GogoTab/releases/tag/v1.20261225.1b0c770)
<!-- VERSION_END -->

## 界面截图

以下截图均使用虚构的演示数据生成，尺寸为 **1280×800**，格式为 **24 位 RGB PNG（无透明通道）**，符合 Chrome Web Store 的商店截图规格。

提交商店时建议上传前五张：`dashboard.png`、`edit-tab.png`、`search.png`、`options.png`、`webdav.png`。

### 标签列表

![GogoTab 标签列表](img/dashboard.png)

### 编辑标签页

![编辑标签页标题和网址](img/edit-tab.png)

### 搜索

![按标题和网址搜索](img/search.png)

### 设置与数据

![GogoTab 设置页](img/options.png)

### WebDAV 自动备份

![WebDAV 自动备份设置](img/webdav.png)

### 空列表

![GogoTab 空状态](img/empty-state.png)

## 安装

1. 获取源码：`git clone https://github.com/1018ji/GogoTab.git`，或从仓库下载源码压缩包。
2. 在 Chrome 地址栏打开 `chrome://extensions`。
3. 打开右上角的「开发者模式」。
4. 点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的 `GogoTab/` 目录。
5. 把 GogoTab 图标固定到工具栏。全新安装时会自动打开一次列表页。

快捷键可在 `chrome://extensions/shortcuts` 中修改，默认是：

- `Alt/Option + Shift + 1`：打开标签列表
- `Alt/Option + Shift + 2`：收纳当前窗口的全部标签页

## 功能

### 收纳

- 点击工具栏图标默认收纳**当前标签页**；在设置页可以把图标点击行为改为「收纳当前窗口」或「打开首页」。
- 工具栏图标的右键菜单提供：收纳当前标签页、收纳本窗口全部标签页、收纳其他窗口的全部标签页、打开标签列表。
- 已经打开的 GogoTab 列表页不会再次被收纳。窗口只剩一个可收纳标签页时，会直接导航到列表页。
- 只收纳可恢复的网址（`http://`、`https://`、`file://`、`ftp://`）；`javascript:`、`data:`、浏览器内置页和扩展页会被跳过。

### 列表管理

- **恢复单个标签页**：点击标签标题。固定在列表中的标签页恢复后仍会保留。
- **恢复分组**：点击分组右侧的「还原当前分组」。默认在新窗口打开，可在设置里改为当前窗口；锁定分组里的全部条目在恢复后仍会保留，固定条目同样会保留。
- **搜索**：按标题、网址或分组名实时过滤；搜索时折叠的分组会自动展开并显示命中项。
- **编辑标签页**：点击行右侧的方框铅笔按钮，修改标题和网址。标题留空时会自动使用新网址的域名；网址必须是可恢复的有效网址，错误会在弹窗内提示。
- **固定**：右侧书签按钮表示固定。未固定为中空书签，固定后为实心书签并带青绿色选中底色。
- **分组操作**：点击分组标题重命名；分组右侧提供还原、锁定／解锁、删除。锁定状态下分组标题旁会显示「已锁定」标记。
- **折叠／展开**：点击分组左侧箭头。
- **拖动整理**：拖动标签行左侧手柄，可以在组内排序、拖到其他分组，或拖到分组卡片外创建新分组。
- **删除与撤销**：删除分组或标签页会移入回收站；Toast 中点击「撤销」可恢复到原位置。
- **回收站**：最多保留最近 100 条；支持恢复条目、彻底删除单条、清空回收站。恢复单标签条目时，如果原分组还在会回到原分组。

### 设置

设置修改后自动保存，不需要手动点保存：

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| 收纳时跳过重复网址 | 开 | 网址已存在列表中时不重复加入 |
| 收纳时跳过固定标签页 | 关 | 浏览器里已固定的标签页留在原位，不被收纳 |
| 整组恢复时在新窗口打开 | 开 | 关闭后在当前窗口打开整组标签页 |
| 单个恢复时在后台打开 | 关 | 开启后恢复单个标签页时留在列表页 |
| 点击工具栏图标时 | 收纳当前标签页 | 可选收纳当前窗口或只打开首页 |
| URL 显示 | 完整 | 可选无、仅域名、缩略、完整 |

「恢复默认设置」只重置偏好，不会删除列表、分组或回收站。

### 导入、导出与自动备份

- **导入**：支持 GogoTab 备份 JSON、旧版本地备份 JSON（包含 `items` 和 `root`）、带 `groups` 的标签页 JSON，以及每行一个网址的 `.txt` 文本。选择文件后会先显示预览，再确认写入。
  - 合并导入：保留现有列表，跳过已存在的网址。
  - 替换现有列表：清空当前分组和回收站后导入；设置项不受影响。
- **导出备份**：导出包含分组、标签页、固定／锁定状态和回收站的 JSON 文件，文件名格式为 `gogotab-backup-YYYY-MM-DD-HH-mm-ss.json`。设置和 WebDAV 账号密码不会写入备份。
- **WebDAV 自动备份**：在「自动备份」卡片勾选「启用自动备份」，填写 WebDAV 目录地址、可选用户名和密码、备份间隔（1–8760 之间的整数小时，默认 24 小时）。保存时会请求访问该服务器来源的权限，之后按间隔通过 HTTPS/HTTP PUT 上传 JSON 备份。
  - 「编辑」可修改已保存的配置；关闭自动备份会立即取消定时任务，但保留配置和最近一次备份时间。
  - 启用后可以点击「立即备份」；失败原因会显示在卡片上，并保留上一次成功备份的时间。
  - 自动任务使用 `chrome.alarms`，需要 Chrome 保持运行。备份文件是未加密的 JSON，请只使用可信的 WebDAV 服务。

### 其他

- 顶栏的 GitHub 按钮在新标签页打开项目仓库；「赞助」打开收款码弹窗。
- 跟随系统深色模式；页面宽度和顶栏操作支持窄屏换行。
- 底部只显示版本号。

## 权限与隐私

完整的隐私说明见 [PRIVACY.md](PRIVACY.md)。

| 权限 | 用途 |
| --- | --- |
| `tabs` | 读取标签页标题、网址，并创建／关闭标签页 |
| `storage`、`unlimitedStorage` | 在本机保存列表、回收站和设置 |
| `contextMenus` | 工具栏图标的右键菜单 |
| `favicon` | 通过 Chrome 的本地 `_favicon` 接口显示网站图标；失败时回退到地球图标 |
| `alarms` | 定时执行 WebDAV 自动备份 |
| 可选的主机权限 `http://*/*`、`https://*/*` | 仅在首次保存 WebDAV 配置时，按所填地址对应的来源请求授权 |

- 没有 `content_scripts`，不向网页注入脚本，也没有远程代码或统计上报。
- 列表默认只保存在本机；只有主动配置 WebDAV 后，备份 JSON 才会发送到你指定的服务器。
- 导出的备份和浏览器里的扩展存储可能包含完整网址与标题；公开分享截图或备份前请先检查隐私内容。回收站最多保留最近 100 条，超出后会裁掉较旧的条目。

## 项目结构

```text
manifest.json              Chrome 扩展清单（MV3）
background.js              Service Worker：事件、消息、状态队列与 WebDAV 备份
lib/
  model.js                 纯数据模型：收纳、恢复、分组、固定、回收站、备份清洗
  import.js                备份解析、合并与替换导入
  webdav.js                WebDAV 地址校验、Basic Auth 与上传
  icons.js                 两个页面共用的内联 SVG 图标
  ui.js                    页面共用的小工具：消息发送、错误格式化
  version.js               发布版本号、commit id 与提交链接
dashboard.html/.css/.js    标签列表页
options.html/.css/.js      设置、导入导出、WebDAV 配置
common.css                 配色变量、深色模式、按钮、Toast
scripts/build-release.mjs  版本注入、Release Notes 与 GogoTab.zip 打包脚本
.github/workflows/release.yml  测试、打包并发布 GitHub Release 的工作流
icons/                     扩展图标（16 / 32 / 48 / 128 / 512 / 1024）
img/                       README 截图和收款码图片
tests/                     Node 内置测试运行器测试
```

本地存储主要使用 `gogotab_state_v1`（旧版 `tabvault_state_v1` 会在首次启动时自动迁移）和 `gogotab_webdav_v1`。

## 测试

```bash
node --test tests/*.test.mjs
```

当前共 **47 项单元测试**，覆盖数据模型清洗、收纳去重、恢复与锁定／固定保留、移动重排、编辑标签页、回收站与撤销原位置、备份格式兼容、合并／替换导入、WebDAV 配置、校验、队列和上传失败处理，以及发布日期的 UTC+8 换算；并已在 Chrome for Testing 中验证列表页、设置页、弹窗、导入导出、WebDAV 自动备份、拖拽撤销及响应式布局。

## 发布（手动触发）

仓库包含 [`.github/workflows/release.yml`](.github/workflows/release.yml)：只有在 GitHub Actions 页面手动运行 `Release` 工作流时，才会执行测试、打包并发布 GitHub Release；普通 `push` 不会触发发布。

```text
v<Action 运行序号>.<UTC+8 编译日期 YYYYMMDD>.<7 位 git commit id>
```

- 编译日期取打包发生时 UTC+8 的日历日；例如 UTC+8 的 2026-10-12 编译得到 `v1.20261012.<commit>`。
- 每次运行序号自动递增；同一天多次发布时日期相同、序号和 commit id 不同。
- 版本号在构建时生成并写入本次产物：`manifest.json` 的 `version_name`、`lib/version.js`、README、扩展页脚和 `GogoTab.zip`，以及 Release 标题／标签／说明。
- Release 附件为重新打包的 `GogoTab.zip`；发布完成后，工作流把同一份版本信息同步回 `main`（`[skip ci]`，不会触发新的发布）。
- 工作流需要由仓库维护者手动触发，不会自行发布。
- Chrome 的数值型 `version` 字段只接受 0–65535 的整数段，因此 `manifest.json` 的 `version` 仍保留 `1.0.0`；面向用户和 Release 的版本使用上面的 `version_name`。

## 赞助

如果 GogoTab 对你有帮助，欢迎请作者喝杯咖啡。感谢每一份支持！

| 微信 | 支付宝 |
| :---: | :---: |
| <img src="img/wechat-pay.png" width="220" height="220" alt="微信收款码" /> | <img src="img/alipay-pay.png" width="220" height="220" alt="支付宝收款码" /> |

也可以在列表页顶栏点击「赞助」打开收款码弹窗。赞助是自愿支持，不会解锁额外功能。

## 许可证

本项目采用 **[PolyForm Noncommercial License 1.0.0](LICENSE)**：

- 允许个人学习、研究、业余项目、非营利机构及其他非商业用途；在许可证范围内可以修改和再分发，并需保留许可证条款。
- **未经作者书面授权，禁止商业使用**，包括把本项目用于商业产品、商业服务或营利活动。如需商业授权，请通过 [GitHub Issues](https://github.com/1018ji/GogoTab/issues) 联系作者。

> 说明：这是**源码公开（source-available）**许可证，不属于 OSI 认可的 open source 许可证。OSI 的开源定义不允许限制商业用途；MIT、Apache-2.0、GPL 等许可证都允许商业使用，因此无法满足「公开源码但禁止商业使用」的要求。

界面中使用的第三方图标：书签图标来自 [Heroicons](https://github.com/tailwindlabs/heroicons)（MIT），方框铅笔图标来自 [Remix Icon](https://github.com/Remix-Design/remixicon)（Apache-2.0）；其余界面图标为项目内联 SVG。
