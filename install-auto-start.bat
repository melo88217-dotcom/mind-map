@echo off
setlocal

set "TARGET=%~dp0start-mind-map.bat"
set "SHORTCUT=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Mind Map Workbench.lnk"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$shell = New-Object -ComObject WScript.Shell; $shortcut = $shell.CreateShortcut('%SHORTCUT%'); $shortcut.TargetPath = '%TARGET%'; $shortcut.WorkingDirectory = '%~dp0'; $shortcut.WindowStyle = 1; $shortcut.Save()"

if errorlevel 1 (
  echo.
  echo Failed to create startup shortcut. Press any key to close.
  pause >nul
  exit /b 1
)

echo Startup shortcut created:
echo %SHORTCUT%
echo.
echo Mind Map Workbench will start automatically after you sign in to Windows.
echo Press any key to close.
pause >nul

endlocal
