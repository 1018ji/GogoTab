# GogoTab

<img src="icons/icon128.png" width="72" height="72" alt="GogoTab 图标" align="right" />

GogoTab 是一个 Chrome 标签页收纳扩展。点击工具栏图标可收纳当前标签页，也可从右键菜单收纳整个窗口，先关闭网页释放内存，之后按标签页或分组恢复。

数据默认只保存在本机。界面支持 English、简体中文、繁體中文、日本語、Deutsch、한국어，默认跟随浏览器语言。个人及非商业使用免费，详见文末的[许可证](#许可证)。

<!-- VERSION_START -->
当前版本：[`v1.0.2+20261226.1489353`](https://github.com/1018ji/GogoTab/commit/14893530d65ab20ba0d01160c848dded69ad1585) · [下载最新版](https://github.com/1018ji/GogoTab/releases/latest) · [本次发布](https://github.com/1018ji/GogoTab/releases/tag/v1.0.2%2B20261226.1489353)
<!-- VERSION_END -->

<p align="center">
  <img src="img/dashboard.png" width="760" alt="GogoTab 英文界面：有数据的标签列表" />
  <br />
  <sub>标签列表</sub>
</p>

<table width="100%" cellspacing="0" cellpadding="8">
  <tr>
    <td align="center" width="50%">
      <img src="img/empty-state.png" width="340" alt="GogoTab 空列表首页（英文界面）" />
      <br /><sub>空列表首页</sub>
    </td>
    <td align="center" width="50%">
      <img src="img/options.png" width="340" alt="GogoTab 英语设置页" />
      <br /><sub>设置页</sub>
    </td>
  </tr>
</table>

## 安装

[从 Chrome 应用商店安装 GogoTab](https://chromewebstore.google.com/detail/gogotab/gngonmjagaafamfofjjdaijmkeiigeil)

也可以直接加载源码，需要 Chrome 111 或更新版本，不用构建。

1. 克隆或下载本仓库。
2. 打开 `chrome://extensions`，开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的 `GogoTab/` 目录。
4. 首次安装会自动打开列表页，可以把图标固定到工具栏。

默认快捷键：Mac 上是 `Command + Shift + 6 / 7 / 8`，Windows/Linux 上是 `Alt + Shift + 1 / 2 / 3`，依次打开列表、收纳当前窗口、收纳当前标签页。冲突或未绑定时，可在 `chrome://extensions/shortcuts` 调整。

## 使用

- 点击工具栏图标默认收纳当前标签页，右键菜单可以收纳当前窗口或其他窗口。点击标签标题恢复，分组右侧可以整组还原、锁定或删除；固定条目和锁定分组里的条目恢复后仍会保留。
- 分组标题可以重命名，点击左侧箭头折叠。标签右侧可以编辑标题和网址、固定或删除；拖动左侧手柄可以排序、跨组移动，拖到分组外会新建分组。
- 搜索框按标题、网址或分组名过滤，并高亮关键词。删除的内容可在回收站恢复或撤销，最多保留最近 100 条。
- 各项偏好可在设置页调整，修改后自动保存；设置页也提供快捷键状态和恢复默认按钮。

## WebDAV 自动备份

设置页可配置 WebDAV 地址、可选账号密码和备份间隔。首次保存时会按需请求该服务器的访问权限；Chrome 需保持运行，也可手动点击「立即备份」。

备份文件是未加密的 JSON，请只使用可信的 WebDAV 服务。导入支持 GogoTab JSON、旧版本地备份、标签页 JSON（含 `groups`）以及每行一个网址的 `.txt`；导出为 GogoTab JSON 备份。

## 隐私

数据默认保存在本机 `chrome.storage.local`，主要使用 `gogotab_state_v1`。扩展没有内容脚本、统计、广告或远程代码；只有主动启用 WebDAV 后，备份 JSON 才会发送到你指定的服务器。权限用途和数据处理说明见 [Privacy Policy](PRIVACY.md)。

## 开发

无需构建。修改源码后在 `chrome://extensions` 刷新扩展即可。运行测试：

```bash
node --test tests/*.test.mjs
```

发布由 `.github/workflows/release.yml` 手动触发，产物为 `GogoTab.zip` 和可选的 `GogoTab.crx`。

## 赞助

如果 GogoTab 对你有帮助，欢迎请作者喝杯咖啡。点击列表页顶栏的「赞助」可查看微信或支付宝收款码。

也可以通过 [PayPal](https://www.paypal.com/paypalme/1018ji) 赞助。

| 微信 | 支付宝 |
| :---: | :---: |
| <img src="img/wechat-pay.png" width="200" height="200" alt="微信收款码" /> | <img src="img/alipay-pay.png" width="200" height="200" alt="支付宝收款码" /> |

## 许可证

本项目采用 [PolyForm Noncommercial License 1.0.0](LICENSE)。个人和非商业用途免费，未经作者书面授权不得商用；商业授权或问题反馈请通过 [GitHub Issues](https://github.com/1018ji/GogoTab/issues) 联系。

这是源码公开（source-available）许可证，不属于 OSI 认可的开源许可证。界面中的书签图标来自 Heroicons（MIT），方框铅笔图标来自 Remix Icon（Apache-2.0）。
