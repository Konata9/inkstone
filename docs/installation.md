# 墨观 Inkstone · 安装详解

> 本文件由 `pnpm build:docs` 自动生成，请勿手动修改。

README 只保留最快路径；这里覆盖手动安装、各平台配置、旧版 Kaku、DSH 配对包与排障。

从 [Releases](https://github.com/Konata9/inkstone/releases) 下载的产物：

| 产物 | 用途 |
| --- | --- |
| `Konata9.inkstone-<vscode-version>.vsix` | VS Code / Cursor / Windsurf / VSCodium |
| `inkstone-ghostty-<version>.zip` | Ghostty 主题 |
| `inkstone-kaku-<version>.zip` | Kaku / WezTerm 色表（Lua + TOML） |
| `inkstone-opencode-<version>.zip` | OpenCode V2 主题 |
| `inkstone-warp-<version>.zip` | Warp 主题（YAML） |
| `inkstone-zed-<version>.zip` | Zed 主题包 |
| `inkstone-dsh-<version>.tgz` | DSH 菜单版插件（六个主题切换） |
| `inkstone-dsh-<variant>-<version>.tgz` | DSH 配对版插件（按明暗自动配对） |
| `inkstone-<version>.zip` | 全部主题产物 + `manifest.json` + 安装说明 |
| `manifest.json` / `SHA256SUMS` | 机器可读索引与校验和 |

## VS Code / Cursor / Windsurf / VSCodium

- [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=Konata9.inkstone)
- [Open VSX](https://open-vsx.org/extension/Konata9/inkstone)（VSCodium 等不接入 Microsoft Marketplace 的编辑器）
- [GitHub Releases](https://github.com/Konata9/inkstone/releases)：下载最新 VSIX

从源码构建并安装：

```bash
pnpm install
pnpm package:vscode
code --install-extension dist/Konata9.inkstone-<vscode-version>.vsix
# Cursor:
cursor --install-extension dist/Konata9.inkstone-<vscode-version>.vsix
```

扩展 ID 为 `Konata9.inkstone`，同一份 VSIX 适用于所有 VS Code 衍生编辑器。安装后在命令面板执行 **Preferences: Color Theme**：

| 变体 | 命令面板里的名称 |
| --- | --- |
| 玄墨 | `墨观 · 玄墨 (Inkstone Xuanmo)` |
| 玄墨 Dimmed | `墨观 · 玄墨 Dimmed (Inkstone Xuanmo Dimmed)` |
| 宣纸 | `墨观 · 宣纸 (Inkstone Xuanzhi)` |
| 宣纸 Dimmed | `墨观 · 宣纸 Dimmed (Inkstone Xuanzhi Dimmed)` |
| 沧海 | `墨观 · 沧海 (Inkstone Canghai)` |
| 青瓷 | `墨观 · 青瓷 (Inkstone Qingci)` |

推荐设置：

```json
{
  "editor.semanticHighlighting.enabled": true,
  "terminal.integrated.minimumContrastRatio": 1,
  "window.titleBarStyle": "custom"
}
```

`terminal.integrated.minimumContrastRatio: 1` 保留主题的终端 ANSI 色板；`window.titleBarStyle: "custom"` 让 workbench 颜色进入标题栏。

## Zed

```bash
pnpm install:zed
```

`inkstone.json` 会复制到 `~/.config/zed/themes/`。Windows 上是 `%APPDATA%\Zed\themes\`（Zed 在 Windows 不读 `~/.config`，`pnpm install:zed` 会按平台选择），settings 文件同名同目录。也可以通过命令面板（`Cmd+K Cmd+T`）搜索主题，或在 `~/.config/zed/settings.json` 中固定明暗配对：

```json
{
  "theme": {
    "mode": "system",
    "light": "墨观 · 宣纸 (Inkstone Xuanzhi)",
    "dark": "墨观 · 玄墨 (Inkstone Xuanmo)"
  }
}
```

| 变体 | Zed 主题名称 | 模式 |
| --- | --- | --- |
| 玄墨 | `墨观 · 玄墨 (Inkstone Xuanmo)` | 暗 |
| 玄墨 Dimmed | `墨观 · 玄墨 Dimmed (Inkstone Xuanmo Dimmed)` | 暗 |
| 宣纸 | `墨观 · 宣纸 (Inkstone Xuanzhi)` | 亮 |
| 宣纸 Dimmed | `墨观 · 宣纸 Dimmed (Inkstone Xuanzhi Dimmed)` | 亮 |
| 沧海 | `墨观 · 沧海 (Inkstone Canghai)` | 暗 |
| 青瓷 | `墨观 · 青瓷 (Inkstone Qingci)` | 亮 |

## Ghostty

```bash
pnpm install:ghostty
```

主题复制到 `$XDG_CONFIG_HOME/ghostty/themes`（设置了 `XDG_CONFIG_HOME` 时），否则 `~/.config/ghostty/themes`。Ghostty 没有 Windows 版，`pnpm install:ghostty` 在 Windows 上会直接报错；用 Kero 的话见下一节。

手动复制：

```bash
mkdir -p ~/.config/ghostty/themes
cp "dist/ghostty/Inkstone Xuanmo" "dist/ghostty/Inkstone Xuanmo Dimmed" \
   "dist/ghostty/Inkstone Xuanzhi" "dist/ghostty/Inkstone Xuanzhi Dimmed" \
   "dist/ghostty/Inkstone Canghai" "dist/ghostty/Inkstone Qingci" \
   ~/.config/ghostty/themes/
```

在 `~/.config/ghostty/config` 中选择：

```ini
# 墨纸组
theme = light:Inkstone Xuanzhi,dark:Inkstone Xuanmo

# 低饱和的一对
theme = light:Inkstone Xuanzhi Dimmed,dark:Inkstone Xuanmo Dimmed

# 海瓷组
theme = light:Inkstone Qingci,dark:Inkstone Canghai
```

只想要一个变体就写 `theme = Inkstone Canghai`。`ghostty +list-themes` 可以确认主题已被识别。

| 变体 | Ghostty 主题名 | 模式 |
| --- | --- | --- |
| 玄墨 | `Inkstone Xuanmo` | 暗 |
| 玄墨 Dimmed | `Inkstone Xuanmo Dimmed` | 暗 |
| 宣纸 | `Inkstone Xuanzhi` | 亮 |
| 宣纸 Dimmed | `Inkstone Xuanzhi Dimmed` | 亮 |
| 沧海 | `Inkstone Canghai` | 暗 |
| 青瓷 | `Inkstone Qingci` | 亮 |

## Kero（终端）

[Kero](https://kero.sh/) 是 libghostty 内核的终端（macOS / Windows / Linux），读 Ghostty 格式的主题文件，但目录规则和 Ghostty 不同：

| 平台 | Kero 读取的主题目录 |
| --- | --- |
| macOS / Linux | `$XDG_CONFIG_HOME/ghostty/themes`，未设置时 `~/.config/ghostty/themes` |
| Windows | `$XDG_CONFIG_HOME/ghostty/themes`，未设置时 `%LOCALAPPDATA%\ghostty\themes` |

```bash
pnpm install:kero
```

安装后打开 **Settings → Appearance → Colors**，在 Light 和 Dark 两个下拉里选 `Inkstone Xuanzhi`、`Inkstone Xuanmo` 等；列表在打开 Settings 时读取目录，不需要重启 Kero。也可以直接写配置（Windows 上同样是 `~/.config/kero/config`）：

```ini
theme = light:Inkstone Xuanzhi,dark:Inkstone Xuanmo
```

选好之后窗口、侧栏与终端一起换色，不只是终端区域。

## Kaku / WezTerm

### Kaku 0.27.1 及以上

Kaku 从 **0.27.1** 起会把 `~/.config/kaku/colors/` 里的 TOML 配色列进 **Settings → Theme**。安装脚本会按版本分流：

```bash
pnpm install:kaku
```

脚本先读 `kaku --version`，没有 CLI 时读 `/Applications/Kaku.app` 里的版本号。0.27.1 及以上只把六个 `.toml` 复制到 `~/.config/kaku/colors/`，并删掉旧版脚本留下的 `~/.config/kaku/inkstone-*.lua`。打开 Settings（`Cmd + ,`）选中即可，Kaku 会自己写入 `config.color_scheme`。

| 变体 | Settings → Theme 里的名称 |
| --- | --- |
| 玄墨 | `Inkstone Xuanmo` |
| 玄墨 Dimmed | `Inkstone Xuanmo Dimmed` |
| 宣纸 | `Inkstone Xuanzhi` |
| 宣纸 Dimmed | `Inkstone Xuanzhi Dimmed` |
| 沧海 | `Inkstone Canghai` |
| 青瓷 | `Inkstone Qingci` |

低于 0.27.1 或没装 Kaku 时，脚本不写入任何文件，只提示版本过低；按下面的 Lua 方式手动安装。

从旧脚本升级时注意：`kaku.lua` 里如果还留着 `dofile(wezterm.config_dir .. '/inkstone-xuanmo.lua')` 这类行，Lua 文件被删掉后会报错，需要删除或注释掉。已经选好的 `config.color_scheme = 'Inkstone Xuanmo'` 不用动，TOML 里的方案同名。

### 旧版 Kaku / WezTerm（Lua）

0.27.1 之前的 Kaku（Settings 里只有 Auto / Kaku Dark / Kaku Light）和 WezTerm 继续用 Lua 表：

```bash
mkdir -p ~/.config/kaku
cp dist/kaku/inkstone-*.lua ~/.config/kaku/
```

把下面三行追加到 `~/.config/kaku/kaku.lua`（Kaku 会自动重载）：

```lua
config.color_schemes = config.color_schemes or {}
config.color_schemes['Inkstone Xuanmo'] = dofile(wezterm.config_dir .. '/inkstone-xuanmo.lua')
config.color_scheme = 'Inkstone Xuanmo'
```

想要暖色就把 `inkstone-xuanmo.lua` 与 `'Inkstone Xuanmo'` 换成上表里对应的文件与名称。

WezTerm 用户把六个 `.lua` 文件放到 `~/.config/wezterm/`，接入方式相同；也可以把 `.toml` 放进 `~/.config/wezterm/colors/`，再让 `config.color_scheme` 等于表里的名称。两种格式都同时包含 `tab_bar` 与 `split`。

## Warp

```bash
pnpm install:warp
```

六个 `.yaml` 会复制到 `~/.warp/themes/`（Linux 为 `${XDG_DATA_HOME:-~/.local/share}/warp-terminal/themes/`，Windows 为 `%APPDATA%\warp\Warp\data\themes\`）。打开 Settings → Appearance → Themes，列表里会出现 `Inkstone Xuanmo` 等六个名字；打开 **Sync with OS** 可以分别指定亮色与暗色变体，例如宣纸 / 玄墨。

Warp 主题只有画布、光标、强调色与 16 色 ANSI 四类字段，没有选区色。`accent` 用于标签页、选中块与焦点，按「红做记号，青做动作」指向各变体的交互蓝；光标沿用 `text.cursor`。

## OpenCode

```bash
pnpm install:opencode
```

六个主题会复制到 `~/.config/opencode/themes/`。在 `~/.config/opencode/cli.json` 里指定：

```json
{
  "$schema": "https://opencode.ai/v2/cli.json",
  "theme": { "name": "inkstone-xuanmo-dimmed", "mode": "dark" }
}
```

也可以按 `Ctrl+P` → **Open settings** → **Theme**，或运行 `/themes` 直接切换。文件名就是主题名：

| 主题名 | 变体 | 模式 |
| --- | --- | --- |
| `inkstone-xuanmo` | 玄墨 | 暗 |
| `inkstone-xuanmo-dimmed` | 玄墨 Dimmed | 暗 |
| `inkstone-xuanzhi` | 宣纸 | 亮 |
| `inkstone-xuanzhi-dimmed` | 宣纸 Dimmed | 亮 |
| `inkstone-canghai` | 沧海 | 暗 |
| `inkstone-qingci` | 青瓷 | 亮 |

OpenCode 的语义 token 全部从同一份色板映射：正文、背景层、语法、diff、Markdown、反馈色与九级 hue scale 都由生成器输出；`accent` 与 `interactive` 都指向各变体的交互蓝，`destructive` 独占错误红。新增主题文件后需要重启 OpenCode。

## DeepSeek Harness (DSH)

DSH 的 Web GUI 与 Desktop 共用同一套渲染层，主题以插件形式安装。**菜单版**把六个主题装进一个插件，在 **Settings → General** 里直接切换：

```bash
dsh plugin --profile web add file:/absolute/path/to/inkstone-dsh-<version>.tgz
```

从源码构建后也可以直接安装目录，`pnpm install:dsh` 默认安装菜单版：

```bash
pnpm install && pnpm build
dsh plugin --profile web add "$PWD/dist/dsh/inkstone-dsh"
```

Windows 上 `pnpm install:dsh` 同样可用（安装入口是 tsx，不再要求 bash）；等价的直接写法是 `dsh plugin --profile web add D:\path\to\dist\dsh\inkstone-dsh`。

重启 `dsh web`，打开 **Settings → General**，在「墨观 Inkstone」一行点选宣纸 / 宣纸 Dimmed / 玄墨 / 玄墨 Dimmed / 沧海 / 青瓷：选择立即生效并记住。「跟随 DSH」把控制权交回 **Appearance** 的 Light / Dark / System —— Light 用宣纸，Dark 用玄墨；「原生 DSH」不叠加任何 Inkstone 样式，便于和 DSH 原生主题对比。卸载：

```bash
dsh plugin --profile web remove inkstone-dsh
```

### 明暗配对包

如果不需要菜单，也可以安装按明暗自动配对的单包：

| 包 | 明（Light） | 暗（Dark） |
| --- | --- | --- |
| `inkstone-dsh-ink` | 宣纸 | 玄墨 |
| `inkstone-dsh-ink-dimmed` | 宣纸 Dimmed | 玄墨 Dimmed |
| `inkstone-dsh-sea` | 青瓷 | 沧海 |

菜单版与配对版都覆盖同一套 token，**一次只装一个**；它们也与其它 DSH 主题插件（如 Catppuccin）互斥，请只保留一个。

插件按 DSH 0.3.0 的颜色 token 阶梯生成，并声明 `engines.dsh: ">=0.2.1-rc.3 <0.4.0-0"`；DSH 仍在预发布期，版本超出区间时会拒绝安装。终端 16 色由终端程序自身决定，不在主题范围内。

## 从源码安装全部

需要 Node 20+；打包 VSIX 时 `vsce` 建议 Node 22。

```bash
pnpm install
pnpm build
pnpm install:ghostty
pnpm install:kero
pnpm install:kaku
pnpm install:warp
pnpm install:opencode
pnpm install:zed
pnpm install:dsh
```

安装脚本都会先执行一次 `pnpm build`。`pnpm install:*` 在 Windows 上同样可用（安装入口是 tsx）；其中 Ghostty 没有 Windows 版、Kaku 是 macOS 独占，这两条会明确拒绝。单独打 VSIX 用 `pnpm package:vscode`，产物在 `dist/`。

## 排障

| 现象 | 检查 |
| --- | --- |
| Kaku 的 Theme 列表里没有墨观 | `kaku --version` 是否 ≥ 0.27.1；TOML 是否在 `~/.config/kaku/colors/` |
| 升级 Kaku 后启动报 Lua 错误 | `kaku.lua` 里是否还留着指向 `inkstone-*.lua` 的 `dofile` |
| Warp 里看不到主题 | `.yaml` 是否在 `~/.warp/themes/`（Linux 为 `~/.local/share/warp-terminal/themes/`）；是否重开 Settings → Appearance → Themes |
| OpenCode 没有新主题 | 主题文件是否在 `~/.config/opencode/themes/`；改完后是否重启 |
| Ghostty 找不到主题 | `ghostty +list-themes`；文件名与 `theme =` 里的名称是否一致 |
| Zed 里看不到主题 | `~/.config/zed/themes/inkstone.json` 是否存在；是否重启或重新打开命令面板 |
| Kero 里看不到墨观 | 主题是否在 Kero 的目录（Windows 是 `%LOCALAPPDATA%\ghostty\themes`）；是否重开了 Settings |
| DSH 安装被拒绝 | DSH 版本是否落在 `>=0.2.1-rc.3 <0.4.0-0`；是否同时装了多个 DSH 主题插件 |

---

[返回仓库 README](../README.md) · [文档首页](README.md) · [官网](https://konata9.github.io/inkstone/)
