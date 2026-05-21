@echo off
setlocal

cd /d "%~dp0"
set "PATH=C:\Program Files\nodejs;%PATH%"

if not exist node_modules (
  echo Installing dependencies...
  call "C:\Program Files\nodejs\npm.cmd" install
  if errorlevel 1 (
    echo.
    echo Failed to install dependencies. Press any key to close.
    pause >nul
    exit /b 1
  )
)

echo Building the local web app...
call "C:\Program Files\nodejs\npm.cmd" run build
if errorlevel 1 (
  echo.
  echo Failed to build the app. Press any key to close.
  pause >nul
  exit /b 1
)

echo Starting Mind Map Workbench...
call "C:\Program Files\nodejs\node.exe" "%~dp0local-server.cjs"

endlocal
