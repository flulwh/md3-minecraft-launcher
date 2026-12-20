<#
.SYNOPSIS
    一键启动 Minecraft Launcher（后端 + 前端 + Electron）。
.DESCRIPTION
    自动查找 Node.js、补充 PATH、按需安装依赖与 Electron 二进制、初始化数据库，
    启动前先清理上一次遗留的旧进程，然后分别在新窗口启动后端和前端服务，
    并在退出时停止本次启动的进程。
.PARAMETER NoWait
    服务就绪后立即退出脚本，不等待按 Enter；服务窗口保持打开。
.PARAMETER WebOnly
    仅启动 Web 前端，不启动 Electron；用浏览器访问 http://127.0.0.1:5173。
#>
param(
    [switch]$NoWait,
    [switch]$WebOnly
)

$ErrorActionPreference = "Stop"
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    $OutputEncoding = [System.Text.Encoding]::UTF8
} catch { }

$root = $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$backendPort = 8787
$frontendPort = 5173
$healthUrl = "http://127.0.0.1:$backendPort/api/v1/health"

function Write-Step {
    param([string]$Text)
    Write-Host ""
    Write-Host ("==> " + $Text) -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Text)
    Write-Host ("    [OK] " + $Text) -ForegroundColor Green
}

function Write-Info {
    param([string]$Text)
    Write-Host ("    " + $Text) -ForegroundColor Gray
}

function Resolve-NodePath {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = @()
    $candidates += "D:\node\node.exe"
    if ($env:ProgramFiles) { $candidates += (Join-Path $env:ProgramFiles "nodejs\node.exe") }
    if (${env:ProgramFiles(x86)}) { $candidates += (Join-Path ${env:ProgramFiles(x86)} "nodejs\node.exe") }
    if ($env:LOCALAPPDATA) { $candidates += (Join-Path $env:LOCALAPPDATA "Programs\nodejs\node.exe") }
    if ($env:NVM_SYMLINK) { $candidates += (Join-Path $env:NVM_SYMLINK "node.exe") }
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
    }
    return $null
}

function Test-PortOpen {
    param([int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        if (-not $async.AsyncWaitHandle.WaitOne(300, $false)) { return $false }
        $client.EndConnect($async)
        return $true
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Wait-ForHttpOk {
    param([string]$Url, [int]$TimeoutSeconds)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        try {
            $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
            if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 400) { return $true }
        } catch { }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

function Wait-ForPortOpen {
    param([int]$Port, [int]$TimeoutSeconds)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-PortOpen -Port $Port) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

function Get-ListeningProcessIds {
    param([int[]]$Ports)
    $ids = @()
    try {
        $connections = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue
        foreach ($conn in $connections) {
            if ($Ports -contains $conn.LocalPort -and $conn.OwningProcess -gt 0) { $ids += $conn.OwningProcess }
        }
    } catch { }
    return @($ids | Where-Object { $_ -gt 0 } | Select-Object -Unique)
}

function Get-LauncherWindowProcessIds {
    $ids = @()
    try {
        Get-Process -ErrorAction SilentlyContinue | Where-Object {
            $_.MainWindowTitle -eq "MC-Launcher-Backend" -or $_.MainWindowTitle -eq "MC-Launcher-Frontend"
        } | ForEach-Object { $ids += $_.Id }
    } catch { }
    return @($ids)
}

function Get-ProjectElectronProcessIds {
    param([string]$ElectronExe)
    $ids = @()
    try {
        if (-not $ElectronExe -or -not (Test-Path -LiteralPath $ElectronExe)) { return @($ids) }
        $target = [System.IO.Path]::GetFullPath($ElectronExe).TrimEnd([char]'\').ToLowerInvariant()
        Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'" -ErrorAction SilentlyContinue | ForEach-Object {
            $path = $_.ExecutablePath
            if ($path) {
                try { $full = [System.IO.Path]::GetFullPath($path).TrimEnd([char]'\').ToLowerInvariant() }
                catch { $full = $path.ToLowerInvariant() }
                if ($full -eq $target) { $ids += $_.ProcessId }
            }
        }
    } catch { }
    return @($ids)
}

function Get-AncestorProcessIds {
    $result = @()
    $current = $PID
    for ($i = 0; $i -lt 16; $i++) {
        $result += $current
        try {
            $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $current" -ErrorAction Stop
            if (-not $proc -or -not $proc.ParentProcessId -or $proc.ParentProcessId -eq 0 -or $proc.ParentProcessId -eq $current) { break }
            $current = $proc.ParentProcessId
        } catch { break }
    }
    return @($result)
}

function Stop-StaleLauncherProcesses {
    param([string]$ElectronExe)
    Write-Step "清理旧进程"
    $targets = @()
    $targets += Get-ListeningProcessIds -Ports @($backendPort, $frontendPort)
    $targets += Get-LauncherWindowProcessIds
    if ($ElectronExe) { $targets += Get-ProjectElectronProcessIds -ElectronExe $ElectronExe }
    $targets = @($targets | Where-Object { $_ -gt 0 } | Select-Object -Unique)

    $ancestors = @(Get-AncestorProcessIds)
    $stopped = 0
    foreach ($id in $targets) {
        if ($ancestors -contains $id) { continue }
        $proc = Get-Process -Id $id -ErrorAction SilentlyContinue
        if (-not $proc) { continue }
        Write-Info ("停止旧进程 PID " + $id + " (" + $proc.ProcessName + ")")
        Start-Process -FilePath "taskkill.exe" -ArgumentList @("/PID", [string]$id, "/T", "/F") -WindowStyle Hidden -Wait -ErrorAction SilentlyContinue | Out-Null
        $stopped++
    }

    if ($stopped -gt 0) {
        Write-Ok ("已清理 " + $stopped + " 个旧进程，等待端口释放...")
        foreach ($port in @($backendPort, $frontendPort)) {
            for ($i = 0; $i -lt 40; $i++) {
                if (-not (Test-PortOpen -Port $port)) { break }
                Start-Sleep -Milliseconds 250
            }
        }
        Write-Ok "端口已释放"
    } else {
        Write-Ok "没有需要清理的旧进程"
    }
}

function Quote-PsLiteral {
    param([string]$Value)
    return "'" + $Value.Replace("'", "''") + "'"
}

function Start-ConsoleWindow {
    param([string]$Title, [string]$WorkDir, [string]$CommandText)
    # Keep service logs out of the user's desktop. The launcher window remains
    # responsible for startup status; backend/frontend run as hidden children.
    $payload = '$Host.UI.RawUI.WindowTitle = ' + (Quote-PsLiteral $Title) + '; ' + $CommandText
    $encoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($payload))
    $argList = @("-NoProfile", "-EncodedCommand", $encoded)
    return (Start-Process -FilePath $script:ShellPath -ArgumentList $argList -WorkingDirectory $WorkDir -WindowStyle Hidden -PassThru)
}

function Invoke-Pnpm {
    param([string[]]$PnpmArgs, [string]$WorkDir)
    Push-Location -LiteralPath $WorkDir
    try {
        if ($script:CorepackPath) {
            & $script:CorepackPath pnpm @PnpmArgs
        } else {
            & $script:PnpmDirectPath @PnpmArgs
        }
        $code = $LASTEXITCODE
        if ($code -ne 0) {
            throw ("pnpm " + ($PnpmArgs -join " ") + " 执行失败（退出码 $code）")
        }
    } finally {
        Pop-Location
    }
}

function Test-PackageSet {
    param([string]$ProjectDir, [string[]]$Packages)
    $modulesDir = Join-Path $ProjectDir "node_modules"
    if (-not (Test-Path -LiteralPath $modulesDir)) { return $false }
    foreach ($pkg in $Packages) {
        $pkgJson = Join-Path $modulesDir ($pkg + "\package.json")
        if (-not (Test-Path -LiteralPath $pkgJson)) { return $false }
    }
    return $true
}

Write-Host "=== Minecraft Launcher 一键启动 ===" -ForegroundColor Cyan

try {
    Write-Step "检查运行环境"
    foreach ($dir in @($backend, $frontend)) {
        if (-not (Test-Path -LiteralPath $dir)) { throw "缺少项目目录：$dir" }
    }

    $nodePath = Resolve-NodePath
    if (-not $nodePath) {
        throw "未找到 Node.js。请安装 Node.js 22 或更高版本（https://nodejs.org/），并加入 PATH 后重试。"
    }
    $nodeVersionOutput = & $nodePath -p "process.versions.node" 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $nodeVersionOutput) {
        throw "无法运行 Node.js：$nodePath"
    }
    $nodeVersion = ([string]$nodeVersionOutput).Trim()
    $nodeMajor = [int]($nodeVersion.Split('.')[0])
    if ($nodeMajor -lt 22) {
        throw "Node.js 版本过低：$nodeVersion（需要 22 或更高版本）。"
    }
    $nodeDir = Split-Path -Parent $nodePath
    if ($env:PATH -notlike "*$nodeDir*") {
        $env:PATH = $nodeDir + ";" + $env:PATH
    }
    Write-Ok "Node.js $nodeVersion  ($nodePath)"

    $shellCmd = Get-Command pwsh -ErrorAction SilentlyContinue
    if (-not $shellCmd) { $shellCmd = Get-Command powershell -ErrorAction SilentlyContinue }
    if (-not $shellCmd) { throw "未找到 PowerShell，无法打开服务窗口。" }
    $script:ShellPath = $shellCmd.Source

    if (Test-Path Env:ELECTRON_RUN_AS_NODE) {
        Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
        Write-Info "已清除 ELECTRON_RUN_AS_NODE 环境变量"
    }
    if ($env:LOCALAPPDATA) {
        $userTemp = Join-Path $env:LOCALAPPDATA "Temp"
        if (-not (Test-Path -LiteralPath $userTemp)) { New-Item -ItemType Directory -Path $userTemp -Force | Out-Null }
        if (-not $env:TEMP -or -not (Test-Path -LiteralPath $env:TEMP) -or $env:TEMP -like "*\Windows\TEMP*") {
            $env:TEMP = $userTemp
            $env:TMP = $userTemp
        }
    }
    $env:COREPACK_ENABLE_DOWNLOAD_PROMPT = "0"

    $script:CorepackPath = $null
    $script:PnpmDirectPath = $null
    $corepackCmd = Get-Command corepack -ErrorAction SilentlyContinue
    $pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue
    if ($corepackCmd) {
        $script:CorepackPath = $corepackCmd.Source
        $script:PnpmCommandText = "corepack pnpm"
        Write-Ok "使用 corepack pnpm"
    } elseif ($pnpmCmd) {
        $script:PnpmDirectPath = $pnpmCmd.Source
        $script:PnpmCommandText = "pnpm"
        Write-Ok "使用 pnpm ($($script:PnpmDirectPath))"
    } else {
        throw "未找到 corepack 或 pnpm。请安装 Node.js 22+（自带 corepack）后重试。"
    }

    Write-Step "准备项目依赖"
    $backendInstalled = $false
    if (-not (Test-PackageSet -ProjectDir $backend -Packages @("fastify", "@prisma/client", "tsx"))) {
        Write-Info "后端依赖缺失，正在执行 pnpm install ..."
        Invoke-Pnpm -PnpmArgs @("install") -WorkDir $backend
        $backendInstalled = $true
        Write-Ok "后端依赖安装完成"
    } else {
        Write-Ok "后端依赖已就绪"
    }

    if (-not (Test-PackageSet -ProjectDir $frontend -Packages @("vite", "react", "electron"))) {
        Write-Info "前端依赖缺失，正在执行 pnpm install ..."
        Invoke-Pnpm -PnpmArgs @("install") -WorkDir $frontend
        Write-Ok "前端依赖安装完成"
    } else {
        Write-Ok "前端依赖已就绪"
    }

    if ($backendInstalled) {
        Write-Info "正在生成 Prisma Client ..."
        Invoke-Pnpm -PnpmArgs @("exec", "prisma", "generate") -WorkDir $backend
        Write-Ok "Prisma Client 生成完成"
    }

    $dbFile = Join-Path $backend "data\launcher.db"
    if (-not (Test-Path -LiteralPath $dbFile)) {
        Write-Step "初始化数据库"
        $dataDir = Split-Path -Parent $dbFile
        if (-not (Test-Path -LiteralPath $dataDir)) { New-Item -ItemType Directory -Path $dataDir -Force | Out-Null }
        $hadDatabaseUrl = Test-Path Env:DATABASE_URL
        $previousDatabaseUrl = $env:DATABASE_URL
        $env:DATABASE_URL = "file:../data/launcher.db"
        try {
            Invoke-Pnpm -PnpmArgs @("exec", "prisma", "migrate", "deploy") -WorkDir $backend
        } finally {
            if ($hadDatabaseUrl) { $env:DATABASE_URL = $previousDatabaseUrl } else { Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue }
        }
        Write-Ok "数据库已初始化"
    } else {
        Write-Ok ("数据库已存在  (" + $dbFile + ")")
    }

    if (-not $WebOnly) {
        Write-Step "检查 Electron"
        $electronDir = Join-Path $frontend "node_modules\electron"
        $electronExe = Join-Path $electronDir "dist\electron.exe"
        if (-not (Test-Path -LiteralPath $electronExe)) {
            $installScript = Join-Path $electronDir "install.js"
            if (-not (Test-Path -LiteralPath $installScript)) { throw "未找到 Electron 安装脚本：$installScript" }
            Write-Info "Electron 二进制缺失，正在下载（可能需要几分钟）..."
            $hadMirror = Test-Path Env:ELECTRON_MIRROR
            $previousMirror = $env:ELECTRON_MIRROR
            if (-not $hadMirror) { $env:ELECTRON_MIRROR = "https://registry.npmmirror.com/-/binary/electron/" }
            Push-Location -LiteralPath $electronDir
            try {
                & $nodePath "install.js"
                if ($LASTEXITCODE -ne 0) { throw "Electron 安装失败（退出码 $LASTEXITCODE）" }
            } finally {
                Pop-Location
                if ($hadMirror) { $env:ELECTRON_MIRROR = $previousMirror } else { Remove-Item Env:ELECTRON_MIRROR -ErrorAction SilentlyContinue }
            }
        }
        if (-not (Test-Path -LiteralPath $electronExe)) { throw "Electron 二进制不可用：$electronExe" }
        Write-Ok "Electron 已就绪"
    }

    $cleanupElectronExe = Join-Path $frontend "node_modules\electron\dist\electron.exe"
    Stop-StaleLauncherProcesses -ElectronExe $cleanupElectronExe

    $startedProcesses = @()

    Write-Step "启动后端"
    if (Test-PortOpen -Port $backendPort) {
        throw "清理后端口 $backendPort 仍被占用，无法启动后端。请手动关闭占用该端口的程序后重试。"
    } else {
        $backendCommand = "Set-Location -LiteralPath " + (Quote-PsLiteral $backend) + "; & " + $script:PnpmCommandText + " dev"
        $backendProc = Start-ConsoleWindow -Title "MC-Launcher-Backend" -WorkDir $backend -CommandText $backendCommand
        $startedProcesses += $backendProc
        Write-Info "后端窗口 PID：$($backendProc.Id)，等待服务就绪（可能需要几十秒）..."
        if (-not (Wait-ForHttpOk -Url $healthUrl -TimeoutSeconds 90)) {
            throw "后端在 90 秒内未就绪：$healthUrl。请查看后端窗口中的错误信息。"
        }
        Write-Ok "后端已就绪：http://127.0.0.1:$backendPort"
    }

    Write-Step "启动前端"
    if (Test-PortOpen -Port $frontendPort) {
        throw "清理后端口 $frontendPort 仍被占用，无法启动前端。请手动关闭占用该端口的程序后重试。"
    } else {
        if ($WebOnly) {
            $frontendCommand = "`$env:VITE_WEB_ONLY = '1'; Set-Location -LiteralPath " + (Quote-PsLiteral $frontend) + "; & " + $script:PnpmCommandText + " dev"
        } else {
            $frontendCommand = "Remove-Item Env:VITE_WEB_ONLY -ErrorAction SilentlyContinue; Set-Location -LiteralPath " + (Quote-PsLiteral $frontend) + "; & " + $script:PnpmCommandText + " dev"
        }
        $frontendProc = Start-ConsoleWindow -Title "MC-Launcher-Frontend" -WorkDir $frontend -CommandText $frontendCommand
        $startedProcesses += $frontendProc
        Write-Info "前端窗口 PID：$($frontendProc.Id)，等待 Vite 就绪..."
        if (-not (Wait-ForPortOpen -Port $frontendPort -TimeoutSeconds 60)) {
            throw "前端在 60 秒内未就绪：http://127.0.0.1:$frontendPort。请查看前端窗口中的错误信息。"
        }
        Write-Ok "前端已就绪：http://127.0.0.1:$frontendPort"
    }

    Write-Host ""
    Write-Host "=== 启动完成 ===" -ForegroundColor Green
    Write-Host ("  后端 API : http://127.0.0.1:" + $backendPort) -ForegroundColor Cyan
    if ($WebOnly) {
        Write-Host ("  前端页面 : http://127.0.0.1:" + $frontendPort + "  （Web 模式）") -ForegroundColor Cyan
    } else {
        Write-Host ("  前端页面 : http://127.0.0.1:" + $frontendPort + "  （Electron 窗口即将弹出）") -ForegroundColor Cyan
    }
    Write-Host ""

    if ($NoWait) {
        Write-Info "服务窗口保持打开；关闭对应窗口即可停止。"
        exit 0
    }

    Write-Host "按 Enter 将停止本次启动的服务并退出。" -ForegroundColor Yellow
    [void](Read-Host)

    if ($startedProcesses.Count -gt 0) {
        Write-Host "正在停止本次启动的服务..." -ForegroundColor Cyan
        foreach ($proc in $startedProcesses) {
            Start-Process -FilePath "taskkill.exe" -ArgumentList @("/PID", [string]$proc.Id, "/T", "/F") -WindowStyle Hidden -Wait -ErrorAction SilentlyContinue | Out-Null
        }
        Write-Host "已停止。" -ForegroundColor Green
    } else {
        Write-Host "没有由本脚本启动的服务需要停止。" -ForegroundColor Gray
    }
} catch {
    Write-Host ""
    Write-Host ("[错误] " + $_.Exception.Message) -ForegroundColor Red
    Write-Host "请根据上方信息修复后重新运行；服务窗口中的输出可帮助排查。" -ForegroundColor Gray
    exit 1
}
