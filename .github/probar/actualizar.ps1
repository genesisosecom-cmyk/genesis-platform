# Instala la 0.4.17 publicada, la deja buscar la version nueva sola, la cierra y mira en cual quedo.
$ErrorActionPreference = 'Continue'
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
Get-Process | Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne 0 } | ForEach-Object { "[ventana] $($_.MainWindowTitle)"; $_.CloseMainWindow() | Out-Null }
Start-Sleep 5
Get-Process | Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne 0 } | ForEach-Object { $_.CloseMainWindow() | Out-Null }
foreach ($i in 1..30) { Start-Sleep 3; if ((Test-Path $exe) -and (Get-Item $exe).VersionInfo.FileVersion -notlike '0.4.17*') { break } }
"[despues] $((Get-Item $exe).VersionInfo.FileVersion)"
exit 0
