param([int]$Port=18620,[string]$DataPath=(Join-Path $PSScriptRoot '.local/demo'),[switch]$Seed,[string]$ConsumerUrl='')
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$jar=Join-Path $PSScriptRoot 'backend/yudao-module-pixdol/target/pixdol-run.jar'
if (!(Test-Path -LiteralPath $jar)) {& "$PSScriptRoot/build.ps1"}
$root=(New-Item -ItemType Directory -Path $DataPath -Force).FullName
New-Item -ItemType Directory -Path .local -Force | Out-Null
if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) {throw "Port in use: $Port"}
$run=Join-Path $root "pixdol-$Port.jar"
Copy-Item -LiteralPath $jar -Destination $run -Force
$vars=@{PORT="$Port";BIND_ADDRESS='127.0.0.1';PIXDOL_DEMO='true';ADMIN_PASSWORD='PixDol-demo';PUBLIC_URL="http://127.0.0.1:$Port";DB_URL="jdbc:h2:file:$($root.Replace('\','/'))/pixdol;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=LOW";DB_USER='sa';DB_PASSWORD='';ART_ROOT="$root/art";MQTT_URL='';S3_ENDPOINT='';REDIS_ENABLED='false';TD_URL='';BILL_INBOX='';CONSUMER_URL='';START_WINDOW_SECONDS='600'}
$vars.CONSUMER_URL=$ConsumerUrl
$previous=@{}
try {
  foreach($k in $vars.Keys){$previous[$k]=[Environment]::GetEnvironmentVariable($k,'Process'); [Environment]::SetEnvironmentVariable($k,$vars[$k],'Process')}
  $java = if (Test-Path "C:\Program Files\Java\jdk-17\bin\java.exe") {"C:\Program Files\Java\jdk-17\bin\java.exe"} else {(Get-Command java.exe).Source}
  $app=Start-Process -FilePath $java -ArgumentList '-Xmx512m','-jar',("`"$run`"") -WindowStyle Hidden -PassThru -RedirectStandardOutput "$root/console.log" -RedirectStandardError "$root/error.log"
} finally {foreach($k in $previous.Keys){[Environment]::SetEnvironmentVariable($k,$previous[$k],'Process')}}
$app.Id | Set-Content -LiteralPath "$root/service.pid"
$ok=$false
for ($i=0;$i -lt 90;$i++){
  Start-Sleep -Seconds 1
  if ($app.HasExited) {break}
  try {if ((Invoke-RestMethod "$($vars.PUBLIC_URL)/admin-api/pixdol/info").demo) {$ok=$true;break}}catch{}
}
if (!$ok) {throw "Startup failed. Inspect $root/console.log"}
Start-Sleep -Seconds 1
if ($Seed) {python tests/acceptance.py --seed --url $vars.PUBLIC_URL; if ($LASTEXITCODE) {throw 'Demo seed failed. Use -Seed only on first start.'}}
Write-Host "PixDol running at $($vars.PUBLIC_URL)  PID $($app.Id)"
