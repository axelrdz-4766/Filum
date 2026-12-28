# SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
# Medir una ventana normal del ZIP de Filum sin leer el nombre del documento.
$ErrorActionPreference = 'Stop'
if (-not ('MarcoFilum' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class MarcoFilum {
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect { public int izquierda, arriba, derecha, abajo; }
    [StructLayout(LayoutKind.Sequential)]
    struct Monitor { public int cb; public Rect area, trabajo; public uint flags; }

    [DllImport("dwmapi.dll")]
    static extern int DwmGetWindowAttribute(IntPtr h, int key, out Rect r, int size);
    [DllImport("user32.dll")]
    static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32.dll")]
    static extern bool GetMonitorInfo(IntPtr obj, ref Monitor m);
    [DllImport("user32.dll")]
    static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")]
    static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll")]
    static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr h);

    public static int[] Medir(IntPtr h) {
        if (h == IntPtr.Zero || IsZoomed(h) || IsIconic(h))
            throw new Exception("Usa una ventana visible sin maximizar ni minimizar.");
        // El marco de DWM se mide en pixeles fisicos. Pedir lo mismo al monitor.
        var anterior = SetThreadDpiAwarenessContext(new IntPtr(-4));
        if (anterior == IntPtr.Zero) throw new Exception("Escala de monitor no disponible.");
        try {
            var m = new Monitor();
            m.cb = Marshal.SizeOf(m);
            Rect r;
            const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
            if (DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, out r, Marshal.SizeOf(typeof(Rect))) != 0 ||
                !GetMonitorInfo(MonitorFromWindow(h, 2), ref m))
                throw new Exception("No se pudo medir el marco o el monitor.");
            return new int[] {
                (int)GetDpiForWindow(h), r.izquierda - m.trabajo.izquierda, r.arriba - m.trabajo.arriba,
                m.trabajo.derecha - r.derecha, m.trabajo.abajo - r.abajo
            };
        } finally {
            SetThreadDpiAwarenessContext(anterior);
        }
    }
}
'@
}
$procesos = @(Get-Process -Name Filum)
if ($procesos.Count -ne 1) { throw 'Abre una sola instancia de Filum.' }
$m = [MarcoFilum]::Medir($procesos[0].MainWindowHandle)
[ordered]@{
    dpi = $m[0]
    izquierda = $m[1]
    arriba = $m[2]
    derecha = $m[3]
    abajo = $m[4]
} | ConvertTo-Json
if ($m[0] -le 0 -or $m[1..4] -lt 0) { throw 'Escala desconocida o ventana fuera del area de trabajo.' }
