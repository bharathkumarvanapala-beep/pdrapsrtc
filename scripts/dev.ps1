$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$backendPath = Join-Path $projectRoot 'backend'
$frontendPath = Join-Path $projectRoot 'frontend'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw 'Node.js is required on PATH.'
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  throw 'npm is required on PATH.'
}

if (-not (Test-Path (Join-Path $backendPath 'node_modules'))) {
  Write-Host 'Installing backend dependencies...'
  npm --prefix $backendPath install
}
if (-not (Test-Path (Join-Path $frontendPath 'node_modules'))) {
  Write-Host 'Installing frontend dependencies...'
  npm --prefix $frontendPath install
}

if (-not (Test-Path (Join-Path $backendPath '.env'))) {
  Write-Host 'Note: backend/.env not found; using built-in development defaults. Copy backend/.env.example to backend/.env to customize.'
}

$backendProc = Start-Process -FilePath 'node' -ArgumentList '--watch', 'src/server.js' -WorkingDirectory $backendPath -NoNewWindow -PassThru
Write-Host "Started backend watcher (PID $($backendProc.Id)) on http://localhost:4000"

try {
  Push-Location $frontendPath
  npm run dev
} finally {
  Pop-Location
  if ($backendProc -and -not $backendProc.HasExited) {
    Write-Host "Stopping backend watcher (PID $($backendProc.Id))..."
    Stop-Process -Id $backendProc.Id -Force -ErrorAction SilentlyContinue
  }
}
