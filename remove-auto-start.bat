@echo off
setlocal

set "SHORTCUT=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Mind Map Workbench.lnk"

if exist "%SHORTCUT%" (
  del "%SHORTCUT%"
  echo Startup shortcut removed:
  echo %SHORTCUT%
) else (
  echo No startup shortcut was found.
)

echo.
echo Press any key to close.
pause >nul

endlocal
