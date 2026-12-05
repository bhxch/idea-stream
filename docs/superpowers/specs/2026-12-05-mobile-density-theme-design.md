# 移动端密度行化 + 主题设置(浅色/深色/AMOLED)设计

日期:2026-12-05
状态:待评审
来源:用户反馈「移动端展示太稀疏,文本占据空间小,信息密度不足;且没有主题设置项」+ 对 Telegram 手机版密度的源码级调研。

## 意图

- **密度**:手机上一屏从现在的 ~5-6 条想法提到 **9-10 条**,做法向 Telegram 靠拢:去掉卡片 chrome、元信息压成薄行、低频操作移进长按菜单。
- **主题**:提供手动主题设置:**跟随系统(默认)/ 浅色 / 深色 / AMOLED(纯黑)**,入口在主页 ⋯(MoreMenu)。

## 调研结论(为什么这么改)

Telegram 安卓源码实测:会话列表行高 70dp(两行布局),预览文字 14dp,消息正文默认 16dp;一屏 10-11 行。它的密度高**不是靠小字**——我们正文 12.5px 比 Telegram 还小,密度却只有一半。差距来自:

1. Telegram 无卡片盒:全宽行 + 发丝线分隔,无圆角/边框/阴影/内边距盒;
2. 元信息不占独立行(时间戳叠在行内);
3. 低频操作不常驻(长按菜单/滑动呼出),每行没有按钮行。

我们移动端 meta 行被规格 §6.10 的「点按目标 ≥32×32」撑到 ≥32px 高,加上卡片四重 chrome,是密度的主要杀手。

## 目标 / 非目标 / 反目标

**目标**
- 移动端(≤767px)列表行化:短想法为主的日常内容下一屏 9-12 条(375×667 小屏 ~7 条);**正文不截断**;
- 主题四档手动可选,首帧前生效(无错色闪烁);
- 桌面端(≥768px)**零视觉变化**;
- AMOLED 档纯黑背景(--bg #000)。

**非目标**
- 桌面端双列卡片不动(规格 §D 的有意设计);
- Composer、FilterBar、Projects/Trash/Webhooks 各页不动(本轮只动想法列表与主题);
- 不做滑动手势(长按菜单够用,留作后续);
- 主题不做跨设备同步(见方案取舍)。

**反目标(什么算失败)**
- 为了密度把正文字号压得更小(正文字号只增不减:12.5px → 14px);
- 触摸目标低于 32×32(规格 §6.10 不破例);
- 桌面端任何可见变化;
- 手动主题后手机状态栏 theme-color 与页面底色不一致。

## 方案与取舍

### 密度:行化(选 B)vs 收紧卡片(弃 A)

- A(弃):保持卡片盒,缩间距、meta 视觉缩小。天花板 ~7 条/屏,chrome 还在。
- B(选):移动端放弃卡片盒,Telegram 式全宽行。预计 68-78px/条 → 9-10 条/屏。代价:🏷🗑 在手机上从常驻按钮改为**长按呼出的底部动作单**。

### 主题存储:localStorage(选)vs 后端 /api/settings(弃)

- 后端方案(弃):跨设备同步,但主题要在**首帧前**生效,走 API 必先闪错色;且要加后端可写键,为一台设备的显示偏好动后端不值。
- localStorage(选):与现有 `idea.tagMode`(AND/OR 偏好)同一约定——**设备本地,不跨设备同步**(手机 AMOLED、桌面浅色各自选,本就是想要的形态)。键名 `idea.theme`,读写 try/catch(无痕模式不炸),模块级单例,照抄 useTagMode 的骨架。

## 设计

### 一、主题(先做,独立提交)

**取值**:`'system' | 'light' | 'dark' | 'amoled'`,默认 `system`。

**状态**:`web/src/composables/useTheme.ts`(模块级单例,含 spec):
- `theme: Ref<ThemeSetting>`(当前**选择**;`system` 时实际生效色随系统);
- `setTheme(t)`:写 localStorage → 更新 `document.documentElement.dataset.theme`(`system` 时**移除**该属性)→ 更新 theme-color meta。

**CSS(theme.css 重写,头注释一并改掉「不提供手动切换开关」的旧决定)**:
- `:root` = 亮色(现状不动);
- `@media (prefers-color-scheme: dark) :root:not([data-theme='light'])` = 暗色(现状的媒体查询,加 `:not` 排除手动亮色);
- `:root[data-theme='dark']`, `:root[data-theme='amoled']` = 同一套暗色令牌(块内容与媒体查询那份**重复**,CSS 没有变量继承机制,重复可接受,注释说明三处要同步改);
- `:root[data-theme='amoled']` 追加覆盖:`--bg: #000000; --panel: #0e0e12; --chip-bg: #1a1a20; --border: #26262c; --shadow` 加深;`color-scheme: dark`。
- 暗色令牌的 `--fg/--muted/--accent/--accent-fg/--danger` 沿用现值。

**首帧应用(index.html)**:`<head>` 里内联一段脚本(在 CSS 链接/样式之后):读 `idea.theme` → 手动档时设 `data-theme` 并把两条 `media` 版 theme-color meta 换成对应单色(`light` #f6f6f8 / `dark` #15151a / `amoled` #000000);`system` 不动 DOM。这段脚本与 useTheme 的映射表(选择→meta 色)是同一逻辑的两处实现,注释互指。

**入口(MoreMenu.vue)**:菜单追加「主题」区:四个互斥项(跟随系统/浅色/深色/AMOLED),当前项前打 ✓(纯文本,不引图标库);沿用现有 32px 触摸目标规则;选中即生效并收起面板?——**不收起**(连续预览四档效果是真实需求,点外部/Esc 才收,与 useDropdown 现行为一致)。

### 二、移动端列表行化(≤767px)

**条目解剖(MessageItem.vue 的 ≤767px 形态,桌面样式零改动)**:

```
┌──────────────────────────────────────┐  ← 无卡片盒:透明底、无边框阴影
│ [☑32] 正文正文正文正文正文正文正文正文 │  ← 14px/1.5,不截断(全文展示)
│        正文正文正文正文正文            │
│        ● [咖啡][豆子] #3 · 2小时前     │  ← 薄 meta 行 ~20px,纯文本+chips
│ (发丝分隔线,与左侧正文对齐)           │
└──────────────────────────────────────┘
```

- 行容器:去 `border/radius/shadow/background`,改 `border-bottom: 1px var(--border)`(最后一条无线),上下 padding 收到 ~8px,左右 0(列表容器给 12px 侧距);
- 正文:`font-size: 14px; line-height: 1.5`,**不截断**——移动端去掉 `line-clamp`,全文展示;桌面维持现状的 3 行 clamp 不动。这是**用户拍定的口径**(2026-12-05):想法列表是阅读面,对齐「Telegram 聊天内消息从不截断」的形态,长内容按需占屏;
- meta 行:高 ~20px、字号 11px;`○/●`(完成态,纯 span 非按钮)、标签 chips(**单行截断**:放不下以 `+N` 收尾,完整标签在标签编辑器里看;不折行,折行会破薄行高度)、`#编号`、相对时间;**🏷🗑 按钮在窄屏 `display: none`**(DOM 保留,桌面悬停逻辑照旧;jsdom 不跑媒体查询,vitest 断言 DOM 结构,可见性归 e2e);
- **键盘/读屏路径不能断**(仓库既有原则:「悬停才显形的按钮不能是唯一入口」):meta 行行尾加一个「更多操作」触发钮,触屏上视觉隐藏(`opacity: 0` + `pointer-events: none`)但**可聚焦,`:focus-within` 显形**——与桌面 🏷🗑 的悬停显形是同一模式;键盘 Tab 到它回车即唤起动作单,完成态的 `aria-pressed` 由它携带;
- 勾选框 32×32 常驻不动(批量选择入口);
- 点按整行仍是打开编辑(现状);选中态视觉从描边改为行底色 `var(--chip-bg)`,高亮闪烁动画同步改背景实现;
- 删除确认条:窄屏不再渲染(它的删除入口在动作单里,见下)。

**长按动作单(新组件 `IdeaActionSheet.vue` + `useLongPress.ts` 组合式)**:
- 触发:pointerdown 起 450ms 计时,位移 >8px 或 pointerup 即取消;`contextmenu` 在列表区域 preventDefault(iOS/Android 长按默认弹的系统菜单要压住);`navigator.vibrate?.(10)` 尽力触觉反馈;
- 动作单:底部滑出面板(遮罩点击/Esc 关),项:**标记完成/取消完成、复制正文、🏷 编辑标签、🗑 删除**;项高 ≥44px;同一套 `--border/--panel` 令牌;复制走 `navigator.clipboard`;
- **长按要接管原生文本选择**:行阅读态加 `user-select: none` 与 `-webkit-touch-callout: none`(不压住的话 iOS 长按弹的是文本选择放大镜,手势不成立)——代价是手机上不能再长按划选复制正文,复制由动作单的「复制正文」承担;编辑态的 textarea 不受影响;
- **删除不做二次确认**:动作单点删除即软删(进回收站)+ toast 提示「已进回收站」——回收站兜底 + 手机上少一步;桌面端确认条不动。(*我的裁量,评审重点之一*)
- 编辑标签:动作单关掉后在对应条目上展开现有 TagEditor(复用 `tagEditing` 状态)。

**MessageList.vue(≤767px)**:gap 9px → 0,分隔线交给条目 border-bottom;其余不动。

**密度账**(行高随内容,不截断):单行条目 ≈ 58px、两行 ≈ 79px、三行 ≈ 103px,更长的全文展示。以「一到两行短想法为主」的真实内容算:375×667 小屏 ~7 条,现代机型(≥800px 视口)9-12 条——对比现状(3 行 clamp + 卡片盒,~110px/条)是翻倍的密度,且长想法不再被截。

### 三、规格 §6.10(触摸目标)合规方式

- 勾选框:仍 32×32;
- 行本体:即 ≥68px 的天然触摸目标(长按/点按都在行上);
- 被删掉的 🏷🗑:不再需要满足——它们的职责转移到行(长按)与动作单(≥44px);
- meta 行内不再有可点控件,不存在「视觉 12px 的按钮」。

## 测试策略

- **vitest**:`useTheme.spec.ts`(读写回落/无痕模式/data-theme 应用);`IdeaActionSheet.spec.ts`(动作项/关闭);`useLongPress.spec.ts`(计时/位移取消/contextmenu);MessageItem/MessageList 现有 spec 随 DOM 变化更新;
- **e2e**:`layout.spec.ts` 的 375px 视口断言与截图基线更新(条目元素清单变化);新增:375px 长按出动作单并完成删除流;桌面端「零变化」走**人工对比**——e2e 落盘截图(不入库,与「截图不提交」的既有约定一致)改造前后各一份并排看,加桌面用例全绿;不引入像素基线对比;MoreMenu 切 AMOLED 后 `html` 计算背景为 #000、刷新后保持(localStorage 生效、无闪烁由首帧脚本保证);
- **闸门**:`bash verify.sh` 全过(README 文档闸门不受影响:两份 README 无主题描述;`web/README.md` 目录清单要补新组件/组合式)。

## 交付顺序

1. 主题(useTheme + theme.css + index.html + MoreMenu + 测试)——独立 commit;
2. 移动端行化(useLongPress + IdeaActionSheet + MessageItem/List 移动形态 + e2e 更新)——独立 commit。

## 留给实现者的裁量

- 动作单的出入场动画细节(尊重现有 `prefers-reduced-motion` 全局规则);
- 长按期间行的视觉反馈(轻微 bg 变化即可);
- 分隔线内缩的精确对齐(与正文左缘对齐,去掉勾选框列宽);
- `contextmenu` preventDefault 只限 ≤767px 或 `(hover: none)` 环境,桌面右键不受影响。

## 我已替用户拍定的点(评审时重点看)

1. 主题存 localStorage,不同步后端(跨设备不同步是特性不是缺陷);
2. 手动主题下连续切换不收起 MoreMenu(便于预览);
3. 移动端删除**无二次确认**(软删 + toast,桌面确认条不动);
4. 一键完成从手机上撤下(进了长按动作单)——完成态符号退化为纯显示;这是密度收益最大也最伤交互的一刀,用户若高频用「一键完成」可要求把它留在 meta 行。
