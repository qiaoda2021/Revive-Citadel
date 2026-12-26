@echo off
setlocal
set "tools=%USERPROFILE%\revive-tools\node-v24.22.1-win-x64"
if exist "%tools%\node.exe" set "PATH=%tools%;%PATH%"
node "%~dp0check.mjs"
set "result=%errorlevel%"
pause
exit /b %result%
