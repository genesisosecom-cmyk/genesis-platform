param([string]$Dir)
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
function Barra($que) {
  $root = [Windows.Automation.AutomationElement]::RootElement
  $c = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ClassNameProperty, 'Taskbar.TaskListButtonAutomationPeer')
  $root.FindAll('Descendants', $c) | Where-Object { $_.Current.Name -match 'Genesis|Electron' } | ForEach-Object { "[$que] BARRA: $($_.Current.Name) | $($_.Current.AutomationId)" }
}
function Cache($q) { (Get-ItemProperty 'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache').PSObject.Properties | Where-Object { $_.Name -like '*Genesis*FriendlyAppName' } | ForEach-Object { "[$q] guardado: $($_.Value)" } }
function Cerrar { Get-Process | Where-Object { $_.Path -like "$env:LOCALAPPDATA\Programs\Genesis*" } | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 4 }
$p = "$env:LOCALAPPDATA\Programs\Genesis Campus Prueba"; $exeP = "$p\Genesis Campus Prueba.exe"
$o = "$env:LOCALAPPDATA\Programs\Genesis Campus"; $exeO = "$o\Genesis Campus.exe"
# 1. Como las primeras de prueba: el .exe de Electron renombrado, sin cambiarle los datos.
New-Item -ItemType Directory -Force $p | Out-Null
$ev = (Get-Content node_modules\electron\package.json | ConvertFrom-Json).version
Invoke-WebRequest "https://github.com/electron/electron/releases/download/v$ev/electron-v$ev-win32-x64.zip" -OutFile "$Dir\e.zip"
Expand-Archive "$Dir\e.zip" $p -Force
Rename-Item "$p\electron.exe" 'Genesis Campus Prueba.exe'
New-Item -ItemType Directory -Force "$p\resources\app" | Out-Null
'{"name":"x","main":"m.js"}' | Set-Content "$p\resources\app\package.json"
"const {app,BrowserWindow}=require('electron');app.setAppUserModelId('com.genesis.campus.desktop');app.whenReady().then(()=>new BrowserWindow({title:'Genesis'}))" | Set-Content "$p\resources\app\m.js"
Remove-Item "$p\resources\default_app.asar" -ErrorAction SilentlyContinue
"[1] exe: $((Get-Item $exeP).VersionInfo.FileDescription)"
Start-Process $exeP; Start-Sleep 15; Barra '1 version vieja'; Cache 1; Cerrar
# 2. La 0.4.17 publicada, encima.
$base = 'https://pub-7a7810ebbb354b3a8896407dc25f3bd8.r2.dev/prueba'
Invoke-WebRequest "$base/Genesis-Campus-Setup-0.4.17.exe" -OutFile "$Dir\v0417.exe"
Remove-Item "$p\resources\app" -Recurse -Force
Start-Process "$Dir\v0417.exe" -ArgumentList '/S' -Wait
"[2] exe: $((Get-Item $exeP).VersionInfo.FileDescription)"
Start-Process $exeP; Start-Sleep 25; Barra '2 actualizada a 0.4.17'; Cache 2; Cerrar
# 3. La de prueba corregida, encima.
Start-Process "$Dir\prueba.exe" -ArgumentList '/S' -Wait
Start-Process $exeP; Start-Sleep 25; Barra '3 prueba corregida'; Cache 3
exit 0
