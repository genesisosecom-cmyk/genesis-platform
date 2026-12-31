param([string]$Canal = 'prueba', [string]$Desde = '1.0.1', [string]$Hasta = '1.0.2')
# Instala la version anterior publicada, la deja buscar la version nueva sola, la cierra y mira en cual quedo.
$ErrorActionPreference = 'Continue'; $ya = 0
$base = 'https://pub-7a7810ebbb354b3a8896407dc25f3bd8.r2.dev/' + $Canal
foreach ($y in 'latest.yml', 'latest-mac.yml') {
  $t = (Invoke-WebRequest "$base/${y}?x=$(Get-Random)").Content; if ($t -is [byte[]]) { $t = [Text.Encoding]::UTF8.GetString($t) }
  "[canal] $y -> $([regex]::Match($t, '(?m)^version:\s*(.+)$').Groups[1].Value)"
}
foreach ($f in 'Genesis-Campus-Windows.exe', 'Genesis-Campus-Mac.dmg') {
  try { $r = Invoke-WebRequest "$base/$f" -Method Head; "[link fijo] $f $($r.StatusCode) $($r.Headers.'Content-Length')" } catch { "[link fijo] $f $($_.Exception.Message)" }
}
$d = "$env:RUNNER_TEMP\v.exe"; Invoke-WebRequest "$base/Genesis-Campus-Setup-$Desde.exe" -OutFile $d
Start-Process $d -ArgumentList '/S' -Wait
$n = if ($Canal -eq 'alumnos') { 'Genesis Campus' } else { 'Genesis Campus Prueba' }
$exe = "$env:LOCALAPPDATA\Programs\$n\$n.exe"
"[antes] $((Get-Item $exe).VersionInfo.FileVersion)"
$log = "$env:RUNNER_TEMP\salida.txt"
$p = Start-Process $exe -RedirectStandardOutput $log -PassThru
foreach ($i in 1..60) { Start-Sleep 3; if ((Get-Content $log -Raw) -match 'has been downloaded') { break } }
Get-Content $log | Where-Object { $_ -match 'actualizacion' } | Select-Object -First 12 | ForEach-Object { "[app] $_" }
Start-Sleep 5
function Version { if (Test-Path $exe) { (Get-Item $exe).VersionInfo.FileVersion } else { 'sin exe' } }
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class V { delegate bool F(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] static extern bool EnumWindows(F f, IntPtr l);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
 public static List<string> Cerrar(int[] ids) { var r = new List<string>(); EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p);
  if (Array.IndexOf(ids, (int)p) >= 0 && IsWindowVisible(h)) { var s = new StringBuilder(200); GetWindowText(h, s, 200); bool e = IsWindowEnabled(h);
   r.Add(s + (e ? " (cerrada)" : " (bloqueada por el cuadro)")); if (e) PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); } return true; }, IntPtr.Zero); return r; } }
"@
foreach ($v in 1..3) { $ids = [int[]]@(Get-Process | Where-Object { $_.Path -eq $exe } | ForEach-Object Id); if (-not $ids) { break }; [V]::Cerrar($ids) | ForEach-Object { "[cierre $v] $_" }; Start-Sleep 4 }
foreach ($i in 1..30) { if ((Version) -like "$Hasta*") { break }; Start-Sleep 2 }
"[despues] $(Version)"
if ((Version) -notlike "$Hasta*") { exit 1 }
# Y que la nueva abra.
$p = Start-Process $exe -PassThru; Start-Sleep 12
"[abre] $((Get-Process | Where-Object { $_.Path -eq $exe -and $_.MainWindowTitle }).MainWindowTitle)"
exit 0
