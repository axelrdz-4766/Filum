@echo off
setlocal
set "FILUM_PORT=0"
set "FILUM_WEB=%~dp0Soporte\filum-web.exe"
echo Select the project folder. Keep this window open.
echo Elige la carpeta del proyecto. Deja esta ventana abierta.
powershell.exe -NoProfile -STA -Command "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Windows.Forms; $f=New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description='Filum - Select project / Elige tu proyecto'; if ($f.ShowDialog() -ne 'OK') {exit}; & $env:FILUM_WEB $f.SelectedPath | ForEach-Object { Write-Host $_; if ($_ -match '(http://127[.]0[.]0[.]1:[0-9]+)$') {Start-Process $Matches[1]} }; exit $LASTEXITCODE"
if errorlevel 1 pause
