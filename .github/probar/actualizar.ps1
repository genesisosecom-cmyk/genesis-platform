# Instala la 0.4.17 publicada, la deja buscar la version nueva sola, la cierra y mira en cual quedo.
$ErrorActionPreference = 'Continue'; $ya = 0
$base = 'https://pub-7a7810ebbb354b3a8896407dc25f3bd8.r2.dev/prueba'
foreach ($y in 'latest.yml', 'latest-mac.yml') {
  $t = (Invoke-WebRequest "$base/${y}?x=$(Get-Random)").Content; if ($t -is [byte[]]) { $t = [Text.Encoding]::UTF8.GetString($t) }
  "[canal] $y -> $([regex]::Match($t, '(?m)^version:\s*(.+)$').Groups[1].Value)"
}
foreach ($f in 'Genesis-Campus-Windows.exe', 'Genesis-Campus-Mac.dmg') {
  try { $r = Invoke-WebRequest "$base/$f" -Method Head; "[link fijo] $f $($r.StatusCode) $($r.Headers.'Content-Length')" } catch { "[link fijo] $f $($_.Exception.Message)" }
}
$d = "$env:RUNNER_TEMP\v.exe"; Invoke-WebRequest "$base/Genesis-Campus-Setup-0.4.17.exe" -OutFile $d
Start-Process $d -ArgumentList '/S' -Wait
$exe = "$env:LOCALAPPDATA\Programs\Genesis Campus Prueba\Genesis Campus Prueba.exe"
"[antes] $((Get-Item $exe).VersionInfo.FileVersion)"
$log = "$env:RUNNER_TEMP\salida.txt"
$p = Start-Process $exe -RedirectStandardOutput $log -PassThru
foreach ($i in 1..60) { Start-Sleep 3; if ((Get-Content $log -Raw) -match 'has been downloaded') { break } }
Get-Content $log | Where-Object { $_ -match 'actualizacion' } | Select-Object -First 12 | ForEach-Object { "[app] $_" }
Start-Sleep 5
function Procesos($t) { Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'Genesis|Setup|Uninstall|old-uninstaller' } | ForEach-Object { "[$t] $($_.ProcessId) $($_.Name) $($_.CommandLine)".Substring(0, [Math]::Min(230, "[$t] $($_.ProcessId) $($_.Name) $($_.CommandLine)".Length)) } }
function Version { if (Test-Path $exe) { (Get-Item $exe).VersionInfo.FileVersion } else { 'sin exe' } }
foreach ($vuelta in 1..2) {
  Get-Process | Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne 0 } | ForEach-Object { "[ventana $vuelta] $($_.MainWindowTitle) cerrar=$($_.CloseMainWindow())" }
  foreach ($s in 2, 8, 20, 40, 60) { Start-Sleep ($s - $ya); $ya = $s; "[$vuelta] a los $s s: $(Version)"; Procesos "$vuelta/$s"; if ((Version) -like '1.*') { break } }
  $ya = 0
  Get-Content $log | Select-Object -Last 6 | ForEach-Object { "[log $vuelta] $_" }
  if ((Version) -like '1.*') { break }
  if ($vuelta -eq 1) { $log = "$env:RUNNER_TEMP\salida2.txt"; Start-Process $exe -RedirectStandardOutput $log; Start-Sleep 25 }
}
Get-ChildItem "$env:LOCALAPPDATA\genesis-campus-desktop-updater" -Recurse -ErrorAction SilentlyContinue | ForEach-Object { "[pendiente] $($_.FullName) $($_.Length)" }
"[despues] $(Version)"
exit 0
