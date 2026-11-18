# AttendHub local installer for Windows (requires Docker Desktop).
#   .\install.ps1 [-WithEngine] | -Stop | -Logs | -Reset
param([switch]$WithEngine, [switch]$Stop, [switch]$Logs, [switch]$Reset)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw "Docker is not installed or not in PATH (install Docker Desktop)." }
$C = @("compose", "-f", "docker-compose.local.yml", "--env-file", ".env.local")
function Rnd { -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 48 | ForEach-Object { [char]$_ }) }
function Run($a) { & docker @a; if ($LASTEXITCODE -ne 0) { throw "docker failed (exit $LASTEXITCODE)" } }
if ($Stop)  { Run ($C + @("--profile", "engine", "down")); exit }
if ($Logs)  { Run ($C + @("--profile", "engine", "logs", "-f", "--tail=100")); exit }
if ($Reset) { Run ($C + @("--profile", "engine", "down", "-v")); Remove-Item .env.local -ErrorAction SilentlyContinue; exit }
if (-not (Test-Path .env.local)) {
  Write-Host "Creating .env.local with random secrets..."
  $lines = @("ENVIRONMENT=development", "OTP_PROVIDER=console", "POSTGRES_PASSWORD=$(Rnd)", "JWT_SECRET=$(Rnd)", "ENCRYPTION_KEY=$(Rnd)",
    "CORS_ORIGINS=http://localhost:3000", "APP_PUBLIC_URL=http://localhost:3000", "FRONTEND_PORT=3000", "BACKEND_PORT=8000",
    "INTERNAL_API_SECRET=$(Rnd)", "SSO_SECRET=$(Rnd)", "ENGINE_ENCRYPTION_KEY=$(Rnd)", "ADMIN_SESSION_SECRET=$(Rnd)", "SHARED_WEBHOOK_SECRET=$(Rnd)")
  [System.IO.File]::WriteAllLines((Join-Path $PSScriptRoot ".env.local"), $lines)
}
$envLines = Get-Content .env.local
if (-not ($envLines -match "^PLATFORM_OWNER_EMAIL=")) { Add-Content .env.local "PLATFORM_OWNER_EMAIL=etesami.er@gmail.com"; $envLines = Get-Content .env.local }  # مالک سیستم
if ($WithEngine) {
  $i = ($envLines | Where-Object { $_ -like "INTERNAL_API_SECRET=*" }).Split("=")[1]
  $s = ($envLines | Where-Object { $_ -like "SSO_SECRET=*" }).Split("=")[1]
  $want = [ordered]@{ ENGINE_BASE_URL = "http://engine:3100"; ENGINE_INTERNAL_SECRET = $i; ENGINE_SSO_SECRET = $s; TENANT_BASE_DOMAIN = "localhost"; ENGINE_PANEL_ORIGIN_TEMPLATE = "http://{slug}.localhost:3100" }
  $add = @()
  foreach ($k in $want.Keys) { if (-not ($envLines -match "^$k=")) { $add += "$k=$($want[$k])" } }
  if ($add.Count -gt 0) { [System.IO.File]::WriteAllLines((Join-Path $PSScriptRoot ".env.local"), ($envLines + $add)) }
}
$profileArgs = @(); if ($WithEngine) { $profileArgs = @("--profile", "engine") }
Write-Host "Building and starting (first run takes several minutes)..."
Run ($C + $profileArgs + @("up", "-d", "--build"))
Write-Host ""
Write-Host "Ready: http://localhost:3000"
Write-Host "Email OTP codes are printed in the backend log: .\install.ps1 -Logs  (look for 'OTP')"
Write-Host "Dev emails (invitations etc.) are caught by Mailpit: http://localhost:8025"
