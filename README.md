# Container Tab Grouper

这个扩展提供一个开关和一个刷新按钮，用来按 Firefox Container 维护原生 tab group。

- 开启开关后，会按当前窗口情况补充分组
- 已经存在的原生分组不会被拆掉或重建
- 未分组的 container 标签会被放进对应的原生组，或新建一个组
- 分组标题会使用 container 名称
- 分组颜色会尽量映射 container 颜色
- 新建或补齐后的分组默认不折叠
- 可选开启“取消分组不提示”，关闭主开关时直接清除所有窗口里已有的原生分组
- 可选开启“无视当前分组”，把当前已经在其他分组里的 container 标签也重新按 container 归组
- 可选开启“无身份标签移出分组”，刷新或自动分组时把没有 Container 身份的标签移出原生分组
- 可选开启“无身份标签排到分组后”，刷新或自动分组时把没有 Container 身份的非固定标签排到 Container 标签后面
- 可选开启“自动刷新分组”，在标签创建、加载更新或移动到窗口时自动补分组
- 可设置“自动刷新延迟时间”，范围 `0` 到 `5000` 毫秒，默认 `300` 毫秒
- 可设置“启动后等待窗口稳定”，范围 `0` 到 `60000` 毫秒，默认 `1000` 毫秒，用于等待 Firefox 会话恢复和标签变化稳定后再自动分组
- 未开启该选项时，会在固定大小的弹窗覆盖层中显示确认界面
- 点击“刷新分组”会按当前窗口现状重新补充分组
- 弹窗会跟随 Firefox 深色模式调整界面颜色

## 安装

1. 打开 Firefox。
2. 访问 `about:debugging#/runtime/this-firefox`。
3. 点击“临时载入附加组件”。
4. 选择这个目录里的 `manifest.json`。
5. 载入后，如果工具栏没有直接显示按钮，先点 Firefox 工具栏上的“扩展”按钮，再把这个扩展固定到工具栏。

## AMO 自分发签名

这个扩展现在已经补好了 AMO 自分发需要的关键 manifest 字段：

- 固定的 add-on ID：`firefox-container-tab-grouper@example.com`
- `browser_specific_settings.gecko.data_collection_permissions.required = ["none"]`

如果你要走 AMO 的 `unlisted` 签名渠道：

1. 登录 Mozilla Add-on Developer Hub。
2. 创建 API key / secret，供 `web-ext sign` 或 AMO API 使用。
3. 选择 `unlisted` / self-distribution 渠道提交。
4. 下载 Mozilla 返回的已签名 `.xpi` 文件进行分发。

注意：`release/` 目录里的 `.xpi` 只是本地打包产物，不是 Mozilla 已签名版本。
本地打包产物统一放在 `release/` 目录下，这个目录已加入 `.gitignore`，不会同步到 git 仓库。

## 使用

1. 点击工具栏里的扩展图标，打开控制面板。
2. 打开开关，扩展会开始按 container 维护分组。
3. 点击“刷新分组”可手动按当前窗口状态重新补充分组。
4. 关闭开关时，扩展会询问是否清除所有窗口中的已有分组。

## 兼容性

这个版本依赖 Firefox 提供的原生 `tabs.group()` 和 `tabGroups.update()` 扩展 API。
如果你的 Firefox 版本不支持这些 API，扩展将无法创建原生可折叠 tab group。
