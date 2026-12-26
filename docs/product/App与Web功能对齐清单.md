# App 与 Web 功能对齐清单

> **现在（2026-12-18）**：Web 有、App 没有的学生侧能力 **11 项**（WP-01…WP-11）；App 已覆盖 13 个模块；作废 1 项（课评）。
> **范围依据**：宪法 4.2.2 —— 除 M10 学习资料外，面向学生的能力全面对齐 Web；⛔ 不对齐管理员后台与商家端。
> **核对口径**：Web 路由取 `frontend/src/routes/layoutRoutes.jsx`，App 路由取 `app/src/app/`，shared 使用情况取 `git grep shared/api app/src`（main `a12a7580`）。

## 一、App 已覆盖

树洞、万能墙、食堂（区域 / 店铺 / 菜品 / 点评 / 榜单 / 搜索）、社团（主页 / 活动 / 动态 / 管理）、二手（含私信）、跑腿、新生指南、课程表与导入、待办、放假日、Moodle 工作台、消息。（校园助手：2026-12-26 从 App 移除，只保留网页版。）

## 二、待对齐（Web 有、App 没有）

状态词：`待spec` → `待开工` → `进行中` → `已完成`；`待裁决` 表示先要所有者拍板。

| ID | 能力 | Web 路由 | Web 上线 | shared 现状 | 后端 | 状态 | 备注 |
|---|---|---|---|---|---|---|---|
| WP-01 | 关注用户 / 他人公开主页 / DORM ID | `user/:id` | 2026-11-03 | `shared/api/users.js` 已有，App 未用 | `routes/users.js` | 待spec | 页面清单 M-03 |
| WP-02 | 校园商城（学生侧：浏览、下单、优惠券、送水多日订购、付款凭证） | `shop/*` | 2026-10-12 起，12-15 仍在更新 | `shared/api/shop.js` 已有，App 未用 | `routes/shop.js` | 待spec | 商家端不对齐；需求见 [requirements/校园商城](requirements/校园商城/商城需求与架构.md) |
| WP-03 | 交友（名片、互相打招呼、拉黑） | `about/date` | 2026-11-16 | `shared/api/date.js` 已有，App 未用 | `routes/date.js` | 待spec | 需求见 [requirements/交友](requirements/交友/交友模块需求.md) |
| WP-04 | 贡献站（贡献榜、我的贡献） | `about/contribute` | 2026-11-16 | `shared/api/contribute.js` 已有，App 未用 | `routes/contribute.js` | 待spec | 需求见 [requirements/贡献站](requirements/贡献站/Dorm贡献站需求.md) |
| WP-05 | 学习日历 +「今天还有 N 项」 | `myzone/calendar` | 2026-10-31 | `shared/utils/studyCalendar.js` 已有 | — | 待spec | 可并入工具 Tab |
| WP-06 | 马来语学习 + md-pay 权益 | `malay` | 2026-11-12 / 11-30 | **无**，需先从 `frontend/` 抽到 shared | `routes/mdPay.js` | 已进 App（2026-12-25；课程全部免费，md-pay 不接） | 是否进 App 需所有者定（含支付） |
| WP-07 | 校园新闻 | `about/campus` 系 | — | **无**，需先抽 | `routes/campusNews.js` | 待spec | |
| WP-08 | 热搜 / 校园此刻 | `about/trending`、`about/campus` | 旧功能 | `shared/api/square.js` 已有，App 未用 | `routes/square.js` | 热搜已进 App（2026-12-25） | C-03 裁决本轮不进广场二级 Tab；要做须另开裁决 |
| WP-09 | 日记 | `myzone/diary` | 旧功能 | `shared/api/diary.js` 已有，App 未用 | `routes/diary.js` | 已进 App（2026-12-25） | 是否算「笔记」：TO-CONFIRM C-06 |
| WP-10 | 友情链接 / eServices | `about/links` | 2026-11-02 | 无（纯前端配置） | — | 待spec | 可并入工具 Tab |
| WP-11 | 广告落地页、等级与算法说明、免责声明、加入我们 | `advertisement/:id`、`about/*` | 旧功能 | `shared/api/advertisements.js` 已有 | — | 待spec | 多为 P16 静态页 |

**另有 3 个未合并 PR 影响对齐面**：AI 翻译 #147（已覆盖 Web + App）、邮件识别待办 #151、Moodle 浏览器扩展 #152（App 不适用）。

## 三、作废

| 能力 | 原因 | 影响 |
|---|---|---|
| 课程评价 | Web 已于 2026-10-31 删除（`refactor: remove course reviews feature`） | 页面清单 T-09 / T-10 / M-10 / P-09 作废 |

## 四、对齐纪律

1. 每一项对齐先写 spec（[specs/README](../specs/README.md)），spec 必须写：对应 Web 页面、复用的 `shared/` 模块、原型屏（没有就先补）、引用的设计规则编号。
2. 优先复用 `shared/`；缺的先抽到 `shared/`，再在 App 里用（[EN-12](../design/08-工程与依赖约束.md)）。
3. 对齐的是**能力与数据契约**，不是 Web 的 UI（[RL-02](../design/01-设计方向与红线.md)）。

## 变更记录

- 2026-12-18：建立（来自对 main `a12a7580` 的盘点）。
