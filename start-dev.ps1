$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$nodeDir = "C:\Program Files\nodejs"
$node = Join-Path $nodeDir "node.exe"
$npm = Join-Path $nodeDir "npm.cmd"

if (-not (Test-Path $node)) {
    Write-Host "Node.js not found at $node." -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $npm)) {
    Write-Host "npm not found at $npm." -ForegroundColor Red
    exit 1
}

$env:PATH = "$nodeDir;$env:PATH"
Set-Location $root

if (-not (Test-Path (Join-Path $root "node_modules"))) {
    Write-Host "Installing dependencies..." -ForegroundColor Yellow
    & $npm install
}

Write-Host "Building Mind Map Workbench..." -ForegroundColor Green
& $npm run build

Write-Host "Starting Mind Map Workbench on http://127.0.0.1:5173" -ForegroundColor Green
Write-Host "Keep this window open while using the site." -ForegroundColor Yellow
& $node (Join-Path $root "local-server.cjs")
