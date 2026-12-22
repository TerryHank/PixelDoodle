param([string]$CacheDir = '', [switch]$SkipUi)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
if (!$SkipUi) {
  Push-Location admin/src/views/pixdol
  try {
    if (!(Test-Path node_modules)) { npm ci --no-audit --no-fund; if ($LASTEXITCODE) {throw 'npm ci failed'} }
    npm run check
    if ($LASTEXITCODE) { throw 'Vue type check failed' }
    npm run build
    if ($LASTEXITCODE) { throw 'Vue build failed' }
  } finally { Pop-Location }
}
if (!$env:JAVA_HOME -and (Test-Path 'C:\Program Files\Java\jdk-17')) {$env:JAVA_HOME='C:\Program Files\Java\jdk-17'}
$cargo = Get-Command cargo -CommandType Application -ErrorAction SilentlyContinue
if ($cargo) {
  & $cargo.Source build --manifest-path backend/yudao-module-pixdol/rust/usage-rs/Cargo.toml --release --locked
  if ($LASTEXITCODE) { throw 'Rust usage engine build failed' }
} else {
  Write-Host 'No Cargo on PATH. An existing native build will be packaged if present, otherwise Java handles usage calculations.'
}
$arguments = @('-s','../deploy/central.xml','-pl','yudao-module-pixdol','-am','package','-B','-ntp','-Dtest=PlatformTest','-Dsurefire.failIfNoSpecifiedTests=false')
if ($CacheDir) { $arguments += "-Dmaven.repo.local=$CacheDir" }
Push-Location backend
try {
  & .\mvnw.cmd @arguments
  if ($LASTEXITCODE) {throw 'Maven package failed'}
} finally {Pop-Location}
Write-Host "PixDol package: $PSScriptRoot/backend/yudao-module-pixdol/target/pixdol-run.jar"
