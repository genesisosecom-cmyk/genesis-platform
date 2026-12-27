Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class W {
 delegate bool E(IntPtr h, IntPtr l); [DllImport("user32.dll")] static extern bool EnumWindows(E e, IntPtr l); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
 [StructLayout(LayoutKind.Sequential)] public struct R { public int L,T,Ri,B; } [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr d, int x, int y, int w, int a, uint f);
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, IntPtr e);
 public static List<string> L() { var r = new List<string>(); EnumWindows((h,l)=>{ var a=new StringBuilder(300); var b=new StringBuilder(200); GetWindowText(h,a,300); GetClassName(h,b,200); R q; GetWindowRect(h,out q); if (IsWindowVisible(h) && q.Ri-q.L>40) r.Add(h.ToInt64()+"|"+b+"|"+a+"|"+q.L+","+q.T+","+(q.Ri-q.L)+","+(q.B-q.T)); return true; }, IntPtr.Zero); return r; }
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct D { [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string n; public short sv,dv,size,extra; public int f; public int x,y,o,fo; public short c,du,yr,tt,co; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string fn; public short lp; public int bpp,w,h,df,fr; public int a,b,cc,d,e,g,hh,ii; }
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool EnumDisplaySettings(string n, int m, ref D d); [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int ChangeDisplaySettings(ref D d, int f);
 public static int Res(int w, int h) { D d = new D(); d.size=(short)Marshal.SizeOf(typeof(D)); EnumDisplaySettings(null,-1,ref d); d.w=w; d.h=h; d.f=0x180000; return ChangeDisplaySettings(ref d,0); }
}
'@
[void][W]::SetProcessDPIAware()
New-Item -ItemType Directory -Force $Salida | Out-Null
$script:num = 0
function Foto($nombre) {
  Despejar
  $script:num++; $b = [Windows.Forms.SystemInformation]::VirtualScreen; $i = New-Object Drawing.Bitmap $b.Width, $b.Height
  [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size)
  $f = '{0:d2}-{1}' -f $script:num, $nombre; $i.Save("$Salida\$f.png"); [W]::L() | Set-Content -Encoding utf8 "$Salida\$f.txt"; Write-Host "FOTO $f $($b.Width)x$($b.Height)"
}
$raiz = [Windows.Automation.AutomationElement]::RootElement
function Controles($ventana) { # todo lo que se puede tocar en las ventanas de arriba
  $t = [Windows.Automation.Condition]::TrueCondition
  foreach ($v in $raiz.FindAll('Children', $t)) { if ($v.Current.Name -notmatch $ventana -and $v.Current.ClassName -notmatch $ventana) { continue }
    foreach ($e in $v.FindAll('Descendants', $t)) { $c = $e.Current; if ($c.Name -and $c.BoundingRectangle.Width -gt 0 -and $c.BoundingRectangle.Width -lt 5000) { [pscustomobject]@{ el = $e; nombre = $c.Name; tipo = $c.ControlType.ProgrammaticName; r = $c.BoundingRectangle } } } }
}
function Anotar($ventana, $archivo) { Controles $ventana | ForEach-Object { "$($_.tipo)|$($_.nombre)|$([int]$_.r.X),$([int]$_.r.Y),$([int]$_.r.Width),$([int]$_.r.Height)" } | Add-Content -Encoding utf8 "$Salida\$archivo.txt" }
function Tocar($ventana, $texto) {
  foreach ($k in 1..10) { $c = Controles $ventana | Where-Object { $_.nombre -match $texto } | Select-Object -Last 1
    if ($c) { $x = [int]($c.r.X + $c.r.Width/2); $y = [int]($c.r.Y + $c.r.Height/2); [void][W]::SetCursorPos($x,$y); Start-Sleep -m 200; [W]::mouse_event(2,0,0,0,[IntPtr]::Zero); [W]::mouse_event(4,0,0,0,[IntPtr]::Zero); Start-Sleep -m 300; [void][W]::SetCursorPos(5,5); Write-Host "TOCO $($c.nombre) $x,$y"; return $true }
    Start-Sleep 1 }
  Write-Host "NO ENCONTRE $texto en $ventana"; return $false
}

# Saca del medio lo que es de la maquina de GitHub (la bienvenida de Windows y las consolas), sin cerrar el agente.
function Despejar { Get-Process UserOOBEBroker, CloudExperienceHostBroker, WWAHost, OOBENetworkConnectionFlow, SystemPropertiesPerformance, SystemPropertiesComputerName, wsl -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  foreach ($l in [W]::L()) { $a = $l.Split('|'); if ($a[2] -notmatch 'Conectar Claude|^claude' -and $a[1] -eq 'ConsoleWindowClass' -or $a[1] -eq 'CASCADIA_HOSTING_WINDOW_CLASS' -or $a[2] -match 'System Properties') { [void][W]::ShowWindow([IntPtr][int64]$a[0], 6) } elseif ($a[1] -match 'OOBE') { [void][W]::ShowWindow([IntPtr][int64]$a[0], 0) } } }

function AlFrente($titulo) { foreach ($l in [W]::L()) { $a = $l.Split('|'); if ($a[2] -match $titulo) { $h = [IntPtr][int64]$a[0]; [void][W]::ShowWindow($h, 9); [void][W]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 3); [void][W]::SetForegroundWindow($h) } } }
