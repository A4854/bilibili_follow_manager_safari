# Bilibili Follow Manager for Safari

这是一个 Safari Web Extension，能够在哔哩哔哩上批量查看、筛选、导出和批量取关当前登录用户的关注列表。

## 功能

- 拉取当前登录用户的关注列表
- 按用户名、UID 进行快速筛选
- 批量勾选和批量取关
- 单个用户单独取关
- 导出已选中的关注用户信息
- 支持 JSON / CSV 导出格式
- 仅在哔哩哔哩站点中启用扩展入口
- 兼容 Safari Web Extension 结构

## 目录说明

- `manifest.json`：扩展配置
- `background.js`：后台脚本，负责拉取关注列表、登录态检测、扩展启用状态以及取关请求
- `popup.html`：弹出页 UI
- `popup.css`：弹出页样式
- `popup.js`：前端交互逻辑，包括筛选、导出、选中状态、批量取关等
- `content.js`：页面脚本入口

## Safari 安装方式

1. 打开 Xcode
2. 选择 File -> New -> Project
3. 选择 Safari Extension App 模板
4. 把本目录中的扩展文件放入生成的 Safari Extension 中
5. 在 Xcode 中选中 Safari Web Extension App，设置签名并运行
6. 在 Safari 中启用开发者模式，允许加载扩展
7. 访问哔哩哔哩并登录账号后使用插件

## 注意事项

- 此扩展依赖当前浏览器中的 Bilibili 登录 Cookie。
- 需要在 Safari 中允许扩展访问 `https://*.bilibili.com/*` 等域名。
- 取关接口会真实修改关注关系，请谨慎操作。
- 如果接口返回 403 / 登录状态失效，请重新登录后重试。

## TodoList

- [ ] 可以按照最后更新时间关注列表进行筛选
- [ ] 可以编辑关注分组
- [ ] 在“编辑关注分组”基础上，可以让 AI 自动对 UP 主进行分组管理

## BugList

- [ ] 导出相关问题：Safari 下导出文件名和扩展名存在兼容性问题，可能显示为 `Unknown` 或无后缀
- [ ] 列表内容遮挡表头：重新打开插件或刷新列表后，列表内容可能覆盖 sticky 表头

## 常见问题

### 1. 无法拉取关注列表

请确认：

- 已登录哔哩哔哩
- 已在 Safari 中允许扩展访问相关站点
- Cookie 未过期

### 2. 取关失败

通常是由于：

- 登录状态失效
- CSRF Cookie 缺失
- 网络或接口限制

## 免责声明

本插件仅用于个人管理自己的关注列表，开发者不对误操作后的后果负责。请在使用前确认当前账号和操作对象。
