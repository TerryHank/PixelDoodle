param([string]$Python="python")
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$runtime=if ($env:STUDIO_RUNTIME){$env:STUDIO_RUNTIME}else{Join-Path $root '.local/pixel'}
$venv=Join-Path $runtime 'venv'
$exe=Join-Path $venv 'Scripts/python.exe'
$requirements=Join-Path $PSScriptRoot 'requirements.txt'
if (Get-Command uv.exe -ErrorAction SilentlyContinue) {
    if (!(Test-Path -LiteralPath $exe)) {
        uv.exe venv --python $Python $venv
        if ($LASTEXITCODE) {throw 'uv venv failed'}
    }
    uv.exe pip install --python $exe -r $requirements
} else {
    if (!(Test-Path -LiteralPath $exe)) {
        & $Python -m venv $venv
        if ($LASTEXITCODE) {throw 'venv failed'}
    }
    & $exe -m pip install -r $requirements
}
if ($LASTEXITCODE) {throw 'Dependency installation failed'}
& $exe -B (Join-Path $PSScriptRoot 'test_gateway.py')
if ($LASTEXITCODE) {throw 'Gateway self-test failed'}
