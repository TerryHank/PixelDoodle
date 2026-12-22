param([int]$Port=18630,[switch]$PreserveLabScreen)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$runtime=if ($env:STUDIO_RUNTIME){$env:STUDIO_RUNTIME}else{Join-Path $root '.local/pixel'}
$source=if ($env:PIXELDOODLE_ROOT){$env:PIXELDOODLE_ROOT}else{Join-Path $root 'PixelDoodle'}
$web=if ($env:STUDIO_WEB){$env:STUDIO_WEB}else{Join-Path $source 'frontend-taro/dist-store'}
$python=Join-Path $runtime 'venv/Scripts/python.exe'
if (!(Test-Path -LiteralPath $python)) { throw 'Studio Python environment missing.' }
if (!(Test-Path -LiteralPath "$web/index.html")){throw 'Build the store H5 first.'}
if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) {throw "Port $Port is already in use"}
$previousLab=$env:PIXDOL_LAB
$previousScreen=$env:PRESERVE_LAB_SCREEN
try {
if (!$env:PIXDOL_LAB -and !(Test-Path -LiteralPath "$runtime/lab.json")) {
  $env:PIXDOL_LAB=Join-Path $PSScriptRoot 'preview.json'
}
$env:PRESERVE_LAB_SCREEN=if($PreserveLabScreen){'1'}else{'0'}
$process=Start-Process -FilePath $python -ArgumentList '-B','-u','-m','uvicorn','server:app','--app-dir','studio','--host','127.0.0.1','--port',"$Port",'--no-access-log' -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput "$runtime/studio.log" -RedirectStandardError "$runtime/studio-err.log"
} finally {
    $env:PIXDOL_LAB=$previousLab
    $env:PRESERVE_LAB_SCREEN=$previousScreen
}
$health=$null
$process.Id | Set-Content -LiteralPath "$runtime/studio.pid"
for ($attempt=0;$attempt -lt 45;$attempt++) {
    if ($process.HasExited) {break}
    try {
        $health=Invoke-RestMethod "http://127.0.0.1:$Port/studio-api/health" -TimeoutSec 2
        if ($health.studio -eq 'PixelDoodle') {
            Write-Output "PixelDoodle http://127.0.0.1:$Port/   Boards configured: $($health.configured)"
            break
        }
    } catch {}
    Start-Sleep -Seconds 1
}
if (!$health -or $health.studio -ne 'PixelDoodle'){throw "See $runtime/studio-err.log"}
Write-Output "Studio launch PID $($process.Id)"
