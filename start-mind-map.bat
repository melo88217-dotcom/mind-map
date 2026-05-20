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

start "" "http://127.0.0.1:5173/"
call "C:\Program Files\nodejs\npm.cmd" run dev

endlocal
