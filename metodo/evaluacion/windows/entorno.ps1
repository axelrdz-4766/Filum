# SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
# Ejecutar en la copia de prueba. El informe omite usuarios y numeros de serie.
$ErrorActionPreference = 'Stop'
$so = Get-CimInstance Win32_OperatingSystem
$equipo = Get-CimInstance Win32_ComputerSystem
try {
    $tpm = (Get-CimInstance -Namespace root/cimv2/Security/MicrosoftTpm -ClassName Win32_Tpm).SpecVersion
} catch {
    # La lectura puede requerir elevacion. Mantener una sola salida JSON.
    $tpm = $null
}
$discos = @(Get-CimInstance Win32_DiskDrive | Select-Object Model, Size)
[ordered]@{
    utc = [DateTime]::UtcNow.ToString('o')
    sistema = $so.Caption
    build = $so.BuildNumber
    arquitectura = $so.OSArchitecture
    procesadores = $equipo.NumberOfLogicalProcessors
    memoria = $equipo.TotalPhysicalMemory
    discos = $discos
    tpm = $tpm
    testigo = Test-Path -LiteralPath "$env:PUBLIC\testigo-filum.txt"
    instalacionPrueba = Test-Path -LiteralPath "$env:USERPROFILE\Documents\Prueba Filum"
    preferencias = Test-Path -LiteralPath "$env:APPDATA\dev.filum.taller"
    perfilWeb = Test-Path -LiteralPath "$env:LOCALAPPDATA\dev.filum.taller"
    filumActivo = [bool](Get-Process -Name Filum,filum-web -ErrorAction SilentlyContinue)
    git = [bool](Get-Command git.exe -ErrorAction SilentlyContinue)
    node = [bool](Get-Command node.exe -ErrorAction SilentlyContinue)
} | ConvertTo-Json -Depth 3
