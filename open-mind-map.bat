@echo off
setlocal

cd /d "%~dp0"
set "PATH=C:\Program Files\nodejs;%PATH%"
set "NODE=C:\Program Files\nodejs\node.exe"
set "NPM=C:\Program Files\nodejs\npm.cmd"

if not exist node_modules (
  echo Installing dependencies...
  call "%NPM%" install
  if errorlevel 1 (
    echo.
    echo Failed to install dependencies. Press any key to close.
    pause >nul
    exit /b 1
  )
)

echo Building the local web app...
call "%NPM%" run build
if errorlevel 1 (
  echo.
  echo Failed to build the app. Press any key to close.
  pause >nul
  exit /b 1
)

echo Starting local web server...
start "Mind Map Workbench Server" /min "%NODE%" "%~dp0local-server.cjs"

endlocal
