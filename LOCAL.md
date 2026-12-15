# 本地版 Brainoff

基于 poi-plugin-brainoff 1.0.3 的已安装包，保留上游许可及原始版本号。poi 通过 plugins-extra 下的目录联接加载本地仓库，kan-auto 按同一优先级查找 CLI 和增设规则。npm 管理的目录与本仓库相互独立。

在仓库根目录使用 PowerShell 可检查挂载目标。

```powershell
$mount = "$env:APPDATA\poi\plugins-extra\node_modules\poi-plugin-brainoff"
Get-Item -LiteralPath $mount | Select-Object LinkType, Target
```

如果迁移到新机器，在目标路径尚不存在时可执行以下命令。

```powershell
New-Item -ItemType Junction -Path $mount -Target (Get-Location).Path
node src/cli.js install-skill codex
```

修改后重新启动 poi 和模拟器，再生成出击方案。快照和方案仍位于用户的 poi 数据目录。

运行 `node test/loadouts.js` 检查 5-1 配装。测试读取本机快照，需要阿武隈改二、武蔵改二、大和改二、伊勢改二、筑摩改二、最上改二特和至少两件可用的甲标的。测试不会推送方案。
