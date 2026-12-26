# GogoTab

<img src="icons/icon128.png" width="72" height="72" alt="GogoTab 图标" align="right" />

GogoTab 是一个 Chrome 标签页收纳扩展。点一下工具栏图标，把当前标签页或窗口收进分组列表，关掉原网页释放内存；需要时再按标签页或分组恢复。

数据默认只保存在本机。源码公开，个人及非商业使用免费，详见文末的许可证说明。

界面支持简体中文和英文，默认自动跟随浏览器语言；没有匹配的语言时使用英语，也可以在设置页手动切换。

<!-- VERSION_START -->
当前版本：[`v1.0.2+20261226.1489353`](https://github.com/1018ji/GogoTab/commit/14893530d65ab20ba0d01160c848dded69ad1585) · [下载最新版](https://github.com/1018ji/GogoTab/releases/latest) · [本次发布](https://github.com/1018ji/GogoTab/releases/tag/v1.0.2%2B20261226.1489353)
<!-- VERSION_END -->

![GogoTab 标签列表](img/dashboard.png)

## 安装

1. 获取源码：`git clone https://github.com/1018ji/GogoTab.git`，或下载仓库压缩包。
2. 打开 `chrome://extensions`，开启右上角的「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的 `GogoTab/` 目录。
4. 可以把图标固定到工具栏，首次安装会自动打开一次列表页。

需要 Chrome 111 或更新版本，不需要构建。

默认快捷键是 `Alt/Option + Shift + 1` 打开标签列表，`Alt/Option + Shift + 2` 收纳当前窗口的全部标签页；可以在 `chrome://extensions/shortcuts` 修改。

## 使用

- 点击工具栏图标默认收纳当前标签页；工具栏图标的右键菜单可以收纳当前标签页、本窗口全部标签页、其他窗口的全部标签页，或打开列表。
- 点击标签标题恢复单个标签页；分组右侧可以整组还原、锁定或删除。固定条目和锁定分组里的条目在恢复后会继续保留。
- 点击分组标题可以重命名，左侧箭头折叠分组。标签右侧的方框铅笔用来修改标题和网址，书签按钮用来固定，`×` 删除。拖动标签行左侧的手柄可以排序、移动到其他分组，或拖到分组外新建分组。
- 搜索框会按标题、网址和分组名即时过滤；搜索时折叠的分组会自动展开。
- 删除分组或标签页后可在提示条里点「撤销」，回收站最多保留最近 100 条。设置修改后自动保存，「恢复默认设置」只重置设置，不会删除列表。

收纳时只会保存 `http`、`https`、`file`、`ftp` 地址，浏览器内置页、扩展页等不支持恢复的网址会被跳过。其他设置可以在设置页调整：例如收纳去重、跳过浏览器固定的标签页、整组新窗口恢复、单条后台恢复、点击图标的行为，以及 URL 显示方式（默认完整显示）。

## 导入、导出与 WebDAV

导入支持 GogoTab 备份 JSON、旧版本地备份 JSON（包含 `items` 和 `root`），以及带 `groups` 的 JSON 或每行一个网址的文本。合并导入会跳过已经存在的网址；替换导入会清空当前分组和回收站，然后写入导入内容。

导出文件名为 `gogotab-backup-YYYY-MM-DD-HH-mm-ss.json`，包含分组、标签页、固定和锁定状态以及回收站。设置和 WebDAV 账号密码不会写入备份。

设置页的「自动备份」可以配置 WebDAV 目录。填写地址、可选用户名和密码、备份间隔（1–8760 小时，默认 24 小时）后启用；第一次保存时会请求该服务器域名的权限。自动备份需要 Chrome 保持运行，也可以手动点「立即备份」；失败原因会显示在卡片上，并保留上一次成功的时间。关闭自动备份不会清除已保存的配置。

备份文件是未加密的 JSON，使用 HTTP 时传输也不会加密，请只使用可信的 WebDAV 服务。

![GogoTab 设置页](img/options.png)

## 隐私与权限

数据默认保存在本机 `chrome.storage.local`。本地存储主要使用 `gogotab_state_v1`。扩展没有内容脚本，不读取网页正文，也没有远程代码、统计或广告。

权限只用于对应功能：`tabs` 读取和恢复标签页，`storage`／`unlimitedStorage` 在本机保存列表和设置，`contextMenus` 提供工具栏右键菜单，`favicon` 显示网站图标，`alarms` 执行 WebDAV 定时备份。WebDAV 的 HTTP/HTTPS 来源权限只在保存配置时按所填地址请求。

只有你主动启用 WebDAV 备份后，备份 JSON 才会发送到你指定的服务器。导出的备份和扩展存储可能包含完整网址和标题，分享前请先检查。完整说明见 [PRIVACY.md](PRIVACY.md)。

## 开发

项目没有构建步骤，修改源码后直接在 `chrome://extensions` 点刷新即可加载。运行测试：

```bash
node --test tests/*.test.mjs
```

目前有 53 项单元测试。发布使用 `.github/workflows/release.yml`，只能在 GitHub Actions 页面手动触发，并填写高于当前 `manifest.version` 的三段数字版本号（例如 `1.0.1`）。工作流会运行测试、打包 `GogoTab.zip`，发布完整版本形如 `v1.0.1+20261226.abcdef0` 的 Tag 和 Release，并把版本信息回写到仓库。

## 赞助

如果 GogoTab 对你有帮助，欢迎请作者喝杯咖啡。列表页顶栏的「赞助」也会弹出收款码。

| 微信 | 支付宝 |
| :---: | :---: |
| <img src="img/wechat-pay.png" width="200" height="200" alt="微信收款码" /> | <img src="img/alipay-pay.png" width="200" height="200" alt="支付宝收款码" /> |

## 许可证

本项目使用 [PolyForm Noncommercial License 1.0.0](LICENSE)。个人和非商业用途免费，未经作者书面授权的商业使用不允许；商业授权或问题反馈可以通过 [GitHub Issues](https://github.com/1018ji/GogoTab/issues) 联系。

严格来说这是源码公开（source-available）许可证，不是 OSI 认可的开源许可证。OSI 的定义不允许限制商业用途，MIT、Apache-2.0、GPL 等许可证也都允许商业使用。

界面中的书签图标来自 Heroicons（MIT），方框铅笔图标来自 Remix Icon（Apache-2.0）。
