@echo off
setlocal
chcp 65001 >nul
title Revive Local - 4317
pushd "%~dp0" || exit /b 1
if exist "%USERPROFILE%\revive-tools\node-v24.22.1-win-x64\node.exe" set "PATH=%USERPROFILE%\revive-tools\node-v24.22.1-win-x64;%PATH%"
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 (
  echo Node.js 24 or later is required.
  pause
  exit /b 1
)
node server.mjs %1
if errorlevel 1 pause
popd
