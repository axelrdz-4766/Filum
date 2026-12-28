# SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
param(
    [Parameter(Mandatory)] [string]$Inicio,
    [Parameter(Mandatory)] [string]$ConTestigo,
    [Parameter(Mandatory)] [string]$Restaurada
)
$ErrorActionPreference = 'Stop'
$referencia = $null
foreach ($i in 0..2) {
    $ruta = @($Inicio, $ConTestigo, $Restaurada)[$i]
    $medida = Get-Content -LiteralPath $ruta -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($medida.sistema -notlike '*Windows 11*' -or !$medida.build -or
        $medida.procesadores -ne 4 -or $medida.memoria -le 5GB -or $medida.memoria -gt 6GB -or
        $medida.discos.Count -ne 1 -or [Math]::Abs([long]$medida.discos[0].Size - 80GB) -gt 32MB) {
        throw "Entorno distinto del protocolo en $ruta"
    }
    if (!$referencia) { $referencia = $medida.build }
    if ($medida.build -ne $referencia) { throw "Cambio de version en $ruta" }
    foreach ($campo in 'instalacionPrueba', 'preferencias', 'perfilWeb', 'filumActivo', 'git', 'node') {
        if ($medida.$campo -isnot [bool] -or $medida.$campo) { throw "Revisar $campo en $ruta" }
    }
    if ($medida.testigo -isnot [bool] -or $medida.testigo -ne ($i -eq 1)) {
        throw "Testigo inesperado en $ruta"
    }
}
"Windows 11 $referencia. Testigo ausente, presente y ausente. Comprobar TPM y hora por separado."
