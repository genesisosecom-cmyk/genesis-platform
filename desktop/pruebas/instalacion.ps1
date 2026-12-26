# Instala la app en silencio en una Windows limpia, la abre y comprueba que Windows la muestre con su nombre
# (en el .exe, en el acceso directo y en la barra de tareas) y no como "Electron". Falla si algo no coincide.
param([string]$Instalador, [string]$Nombre, [string]$Id, [string]$Salida)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Salida | Out-Null
$fallas = @()
Start-Process $Instalador -ArgumentList '/S' -Wait
$exe = "$env:LOCALAPPDATA\Programs\$Nombre\$Nombre.exe"
if (-not (Test-Path $exe)) { throw "No se instaló en $exe" }
$v = (Get-Item $exe).VersionInfo
"EXE: descripcion='$($v.FileDescription)' producto='$($v.ProductName)' empresa='$($v.CompanyName)' version='$($v.FileVersion)' derechos='$($v.LegalCopyright)'"
if ($v.FileDescription -ne $Nombre -or $v.ProductName -ne $Nombre) { $fallas += 'el .exe no lleva el nombre de la app' }
$sh = New-Object -ComObject Shell.Application
$menu = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs"
$lnk = $sh.Namespace($menu).ParseName("$Nombre.lnk")
$idLnk = if ($lnk) { $lnk.ExtendedProperty('System.AppUserModel.ID') } else { '(no hay acceso directo)' }
"ACCESO DIRECTO: $Nombre id=$idLnk"
if ($idLnk -ne $Id) { $fallas += 'el acceso directo no tiene el id de la app' }
Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' | Get-ItemProperty | Where-Object DisplayName -like "$Nombre*" | ForEach-Object { "APLICACIONES: '$($_.DisplayName)' de '$($_.Publisher)'" }
Start-Process $exe
$titulo = ''
foreach ($i in 1..30) {
  Start-Sleep 2
  $p = Get-Process | Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if ($p) { $p.Refresh(); $titulo = $p.MainWindowTitle; if ($titulo -and $titulo -ne 'Genesis') { break } }
}
Start-Sleep 5
"VENTANA: '$titulo'"
if ($titulo -notlike 'Genesis*') { $fallas += "la ventana no abrió el campus (título: '$titulo')" }
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
$root = [Windows.Automation.AutomationElement]::RootElement
$cond = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ClassNameProperty, 'Taskbar.TaskListButtonAutomationPeer')
$botones = @($root.FindAll('Descendants', $cond) | ForEach-Object { "$($_.Current.Name) | $($_.Current.AutomationId)" })
$botones | ForEach-Object { "BARRA DE TAREAS: $_" }
$b = [Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object Drawing.Bitmap $b.Width, $b.Height
[Drawing.Graphics]::FromImage($bmp).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size)
$bmp.Save("$Salida\$($Nombre -replace ' ','-').png")
if (-not ($botones | Where-Object { $_ -like "$Nombre - *| Appid: $Id" })) { $fallas += 'la barra de tareas no la muestra con su nombre' }
Get-Process | Where-Object { $_.Path -eq $exe } | Stop-Process -Force -ErrorAction SilentlyContinue
if ($fallas) { $fallas | ForEach-Object { "::error::$_" }; exit 1 }
"OK: Windows la muestra como '$Nombre'"
