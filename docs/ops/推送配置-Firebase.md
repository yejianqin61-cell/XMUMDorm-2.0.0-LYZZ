# 推送配置：Firebase（安卓）

> 配好之前，App 能正常用，只是收不到系统通知。iOS 要另外的 Apple 账号（#242）。

## 1. 建项目、拿客户端配置

1. 打开 <https://console.firebase.google.com>，用 Google 账号登录，点「创建项目」。名称随意（例如 `xmum-dorm`），Google Analytics 可以关掉。
2. 项目首页点安卓图标「添加应用」。**Android 软件包名称**填 `com.xmumdorm.app`（一个字不能错），其他留空。
3. 下载 `google-services.json`。后面「添加 SDK」的步骤跳过。

## 2. 拿服务端密钥

1. 左上角齿轮 → 项目设置 → 服务账号。
2. 点「生成新的私钥」，下载一个 JSON 文件。**这是密钥**：不要发到聊天里，不要放进仓库。

## 3. 配到后端（Railway）

在后端服务的 Variables 里加两项：

| 变量 | 值 |
|---|---|
| `FCM_SERVICE_ACCOUNT_JSON` | 第 2 步那个文件的**全部内容** |
| `ENABLE_BACKGROUND_JOBS` | `1`（课前提醒和报名截止提醒靠定时任务；已经是 1 就不用改） |

保存后 Railway 会自动重新部署。

## 4. 配到打包流水线

在仓库根目录执行，把第 1 步下载的文件路径换成你的：

```bash
gh secret set GOOGLE_SERVICES_JSON < ~/Downloads/google-services.json
```

本机自己打包时，把这个文件放到 `app/google-services.json`（已被忽略，不会提交）。

## 5. 验证

1. 重新打安装包并安装。
2. 登录后到 设置 → 消息推送，打开开关，允许通知。
3. 用另一个账号给你发一条私信。通知栏应出现「你有新消息」，点开进到会话。

## 出问题时

| 现象 | 多半是 |
|---|---|
| 开关打开后显示「尚未连接」 | 安装包里没有 `google-services.json`（第 4 步之后要重新打包） |
| 开关正常但收不到 | 后端没配 `FCM_SERVICE_ACCOUNT_JSON`，或内容没粘全 |
| 只收不到课前和报名提醒 | `ENABLE_BACKGROUND_JOBS` 不是 `1` |
| 手机在中国大陆网络下收不到 | FCM 依赖 Google 服务，国内网络和部分国产手机不可用 |
