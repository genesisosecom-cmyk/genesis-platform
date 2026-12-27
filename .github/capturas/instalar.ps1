param([string]$Salida)
. "$PSScriptRoot\comun.ps1"
$ErrorActionPreference = 'Continue'
"Windows: $((Get-CimInstance Win32_OperatingSystem).Caption) · idioma $((Get-UICulture).Name)"
"Resolucion: $([W]::Res(1920,1080))"
Get-Process | Where-Object MainWindowTitle | ForEach-Object { "ABIERTA $($_.ProcessName) $($_.MainWindowTitle)" }
Foto 'antes'
# En español y con el filtro de Windows como viene de fábrica
if ($env:IDIOMA -eq 'si') { try { Install-Language es-ES -ErrorAction Stop | Out-Host; Set-WinUILanguageOverride es-ES; Set-WinUserLanguageList es-AR,es-ES -Force; Set-Culture es-AR
  $k = 'HKCU:\Control Panel\Desktop'; foreach ($n in 'PreferredUILanguages','PreferredUILanguagesPending') { New-ItemProperty $k -Name $n -PropertyType MultiString -Value @('es-ES') -Force | Out-Null }; New-Item "$k\MuiCached" -Force | Out-Null; New-ItemProperty "$k\MuiCached" -Name MachinePreferredUILanguages -PropertyType MultiString -Value @('es-ES') -Force | Out-Null } catch { "IDIOMA: $_" } }
$e = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer'
"SmartScreen antes: $((Get-ItemProperty $e -Name SmartScreenEnabled -ErrorAction SilentlyContinue).SmartScreenEnabled) · politica $((Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\System' -ErrorAction SilentlyContinue).EnableSmartScreen)"
Set-ItemProperty $e -Name SmartScreenEnabled -Value 'Warn'
"UAC: $((Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System').EnableLUA)"
# El instalador publicado para los alumnos, con la marca de "bajado de internet"
$B = 'https://pub-7a7810ebbb354b3a8896407dc25f3bd8.r2.dev/alumnos'
$yml = (Invoke-WebRequest "$B/latest.yml").Content; if ($yml -is [byte[]]) { $yml = [Text.Encoding]::UTF8.GetString($yml) }
$nombre = [regex]::Match($yml, 'path: *(\S+)').Groups[1].Value; $d = "$env:USERPROFILE\Downloads"; New-Item -ItemType Directory -Force $d | Out-Null
Invoke-WebRequest "$B/$nombre" -OutFile "$d\$nombre"
Set-Content "$d\$nombre" -Stream Zone.Identifier -Value "[ZoneTransfer]`r`nZoneId=3`r`nHostUrl=$B/$nombre"
Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue; Start-Sleep 5; if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer; Start-Sleep 5 }
Despejar; Start-Sleep 2; Foto 'escritorio'
New-Item 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' -Force | Out-Null; Set-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' -Name HideFirstRunExperience -Value 1 -Type DWord
explorer.exe $d; Start-Sleep 6; Foto 'descargas'
Get-Process smartscreen -ErrorAction SilentlyContinue | Stop-Process -Force
explorer.exe "$d\$nombre"; Start-Sleep 12; Foto 'cartel'; Anotar '.' 'cartel-controles'
if (Tocar '.' '^(M.s informaci.n|More info)$') { Start-Sleep 2; Foto 'cartel-mas-informacion'; Anotar '.' 'mas-informacion-controles'; [void](Tocar '.' '^(Ejecutar de todas formas|Run anyway)$') ; Start-Sleep 8 }
foreach ($k in 1..6) {
  Foto "instalador-$k"; Anotar '^Instalaci.n de Genesis|^Genesis Campus|Installer Language|Idioma del instalador' "instalador-$k-controles"
  $bot = Controles '^Instalaci.n de Genesis|^Genesis Campus|Installer Language|Idioma del instalador' | Where-Object { $_.nombre -match '^(&?Siguiente|&?Instalar|&?Terminar|OK|Aceptar|&?Next|&?Install|&?Finish)' }
  if (-not $bot) { Start-Sleep 20; continue }
  if ($bot[-1].nombre -match 'Terminar|Finish') { break }
  [void](Tocar '^Instalaci.n de Genesis|^Genesis Campus|Installer Language|Idioma del instalador' '^(&?Siguiente|&?Instalar|OK|Aceptar|&?Next|&?Install)'); Start-Sleep 3
}
# El aviso del navegador al bajarlo
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($edge) { Get-Process | Where-Object { $_.Path -like '*Genesis Campus*' } | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Process $edge -ArgumentList '--no-first-run','--lang=es-419','--start-maximized',"$B/$nombre"; Start-Sleep 25; Foto 'edge-descarga'; Anotar 'Edge' 'edge-controles'; Start-Sleep 20; Foto 'edge-descarga-2' }
Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force
# Conectar Claude: la misma ventana que abre la app en una compu que nunca lo tuvo. Sin iniciar sesion.
$env:Path = ($env:Path -split ';' | Where-Object { $_ -notmatch 'Git|msys|mingw' }) -join ';'
node -e "import('file:///$($PWD.Path.Replace('\','/'))/desktop/src/claude.js').then((m) => console.log('abrio', m.resolveClaude(), m.openLoginTerminal()))"
foreach ($k in 1..7) { Start-Sleep 9; Foto "claude-$k" }
Anotar 'Edge|Claude' 'claude-controles'
exit 0
