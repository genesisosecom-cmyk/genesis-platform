param([string]$Foto)
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class V { delegate bool E(IntPtr h, IntPtr l);
[DllImport("user32.dll")] static extern bool EnumWindows(E e, IntPtr l); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
public static List<string> L() { var r = new List<string>(); EnumWindows((h,l)=>{ var a=new StringBuilder(300); var b=new StringBuilder(200); GetWindowText(h,a,300); GetClassName(h,b,200); if (a.Length>0) r.Add((IsWindowVisible(h)?"VISIBLE ":"oculta ")+b+" | "+a); return true; }, IntPtr.Zero); return r; } }
'@
[V]::L() | Where-Object { $_ -match 'Console|CASCADIA|Conectar|Genesis' }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save($Foto)
