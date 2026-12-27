@echo off
setlocal
set "tools=%USERPROFILE%\revive-tools"
if exist "%tools%\node-v24.22.1-win-x64\node.exe" set "PATH=%tools%\node-v24.22.1-win-x64;%PATH%"
if exist "%tools%\node_modules\playwright" set "NODE_PATH=%tools%\node_modules"
node "%~dp0analysis-preview.cjs"
if errorlevel 1 (
  echo Local preview failed. See Revive_Defense\console\README.md
  pause
  exit /b 1
)
