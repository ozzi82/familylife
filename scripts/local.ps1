# Local development helper (Windows). Uses a project-only Postgres cluster in .local\pgdata
# on port 5433 and the generated, gitignored .env.local. Synthetic data only.
#
#   .\scripts\local.ps1 start   # start the local database
#   .\scripts\local.ps1 deploy  # apply migrations and (re)create login users
#   .\scripts\local.ps1 test    # run all tests, including database (RLS) tests
#   .\scripts\local.ps1 web     # start the database, then the web app on http://localhost:3000
#   .\scripts\local.ps1 stop    # stop the local database
param([Parameter(Mandatory)][ValidateSet('start', 'stop', 'deploy', 'test', 'web')][string]$Command)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

$pgBin = $env:PG_BIN
if (-not $pgBin) {
  $pgBin = Get-ChildItem 'C:\Program Files\PostgreSQL' -Directory -ErrorAction SilentlyContinue |
    Sort-Object { [int]$_.Name } -Descending | Select-Object -First 1 |
    ForEach-Object { Join-Path $_.FullName 'bin' }
}
if (-not $pgBin -or -not (Test-Path (Join-Path $pgBin 'pg_ctl.exe'))) {
  throw 'PostgreSQL binaries not found. Set PG_BIN to the folder containing pg_ctl.exe.'
}
$pgCtl = Join-Path $pgBin 'pg_ctl.exe'
$dataDir = Join-Path $root '.local\pgdata'

if (-not (Test-Path '.env.local')) { throw '.env.local is missing. See docs/deploy/LOCAL.md.' }
Get-Content '.env.local' | Where-Object { $_ -match '^[A-Z_]+=' } | ForEach-Object {
  $k, $v = $_ -split '=', 2
  Set-Item "env:$k" $v
}

function Start-Db {
  & $pgCtl -D $dataDir status *> $null
  if ($LASTEXITCODE -ne 0) {
    & $pgCtl -D $dataDir -l (Join-Path $root '.local\postgres.log') -o '-p 5433' -w start
    if ($LASTEXITCODE -ne 0) { throw 'Could not start the local database. See .local\postgres.log.' }
  }
}

switch ($Command) {
  'start' { Start-Db }
  'stop' { & $pgCtl -D $dataDir -m fast stop }
  'deploy' { Start-Db; pnpm --filter '@familylife/database' db:deploy }
  'test' { Start-Db; pnpm test }
  'web' { Start-Db; pnpm --filter '@familylife/web' dev }
}
exit $LASTEXITCODE
