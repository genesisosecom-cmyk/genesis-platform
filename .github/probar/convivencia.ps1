param([string]$Dir)
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
function Barra($que) {
  $root = [Windows.Automation.AutomationElement]::RootElement
  $c = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ClassNameProperty, 'Taskbar.TaskListButtonAutomationPeer')
  $root.FindAll('Descendants', $c) | Where-Object { $_.Current.Name -match 'Genesis|Electron' } | ForEach-Object { "[$que] BARRA: $($_.Current.Name) | $($_.Current.AutomationId)" }
}
function Cerrar { Get-Process | Where-Object { $_.Path -like "$env:LOCALAPPDATA\Programs\Genesis*" } | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 4 }
$p = "$env:LOCALAPPDATA\Programs\Genesis Campus Prueba"; $exeP = "$p\Genesis Campus Prueba.exe"
$o = "$env:LOCALAPPDATA\Programs\Genesis Campus"; $exeO = "$o\Genesis Campus.exe"
# 1. Como las primeras de prueba: el .exe de Electron renombrado, sin cambiarle los datos.
New-Item -ItemType Directory -Force $p | Out-Null
Copy-Item 'node_modules\electron\dist\*' $p -Recurse -Force
Rename-Item "$p\electron.exe" 'Genesis Campus Prueba.exe'
New-Item -ItemType Directory -Force "$p\resources\app" | Out-Null
'{"name":"x","main":"m.js"}' | Set-Content "$p\resources\app\package.json"
"const {app,BrowserWindow}=require('electron');app.setAppUserModelId('com.genesis.campus.desktop');app.whenReady().then(()=>new BrowserWindow({title:'Genesis'}))" | Set-Content "$p\resources\app\m.js"
Remove-Item "$p\resources\default_app.asar" -ErrorAction SilentlyContinue
Start-Process $exeP; Start-Sleep 15; Barra '1 version vieja'; Cerrar
# 2. La 0.4.17 publicada, encima.
$base = 'https://pub-7a7810ebbb354b3a8896407dc25f3bd8.r2.dev/prueba'
Invoke-WebRequest "$base/Genesis-Campus-Setup-0.4.17.exe" -OutFile "$Dir\v0417.exe"
Remove-Item "$p\resources\app" -Recurse -Force
Start-Process "$Dir\v0417.exe" -ArgumentList '/S' -Wait
"[2] exe: $((Get-Item $exeP).VersionInfo.FileDescription)"
Start-Process $exeP; Start-Sleep 25; Barra '2 actualizada a 0.4.17'; Cerrar
# 3. La de prueba corregida, encima.
Start-Process "$Dir\prueba.exe" -ArgumentList '/S' -Wait
Start-Process $exeP; Start-Sleep 25; Barra '3 prueba corregida'
# 4. La oficial, con la de prueba abierta.
Start-Process "$Dir\oficial.exe" -ArgumentList '/S' -Wait
Start-Process $exeO; Start-Sleep 25; Barra '4 las dos juntas'
Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -like '*Genesis*' } | ForEach-Object { "[4] ventana: $($_.MainWindowTitle) <- $($_.Path)" }
# Abrir la oficial dos veces: sigue siendo una sola ventana.
Start-Process $exeO; Start-Sleep 8
"[5] ventanas de la oficial: $(@(Get-Process | Where-Object { $_.Path -eq $exeO -and $_.MainWindowHandle -ne 0 }).Count)"
Get-ChildItem $env:APPDATA -Directory | Where-Object Name -like '*enesis*' | ForEach-Object { "[6] datos: $($_.Name)" }
Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' | Get-ItemProperty | Where-Object DisplayName -like '*Genesis*' | ForEach-Object { "[6] instaladas: $($_.DisplayName) ($($_.Publisher))" }
# Instalar encima de una version previa y desinstalar.
Cerrar
$u = Get-ChildItem $o -Filter 'Uninstall*.exe' | Select-Object -First 1
Start-Process $u.FullName -ArgumentList '/S' -Wait; Start-Sleep 8
"[7] oficial desinstalada: $(-not (Test-Path $exeO)); la de prueba sigue: $(Test-Path $exeP)"
exit 0
