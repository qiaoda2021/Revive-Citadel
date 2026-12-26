@echo off
setlocal
set "tools=%USERPROFILE%\revive-tools"
if exist "%tools%\node-v24.22.1-win-x64\node.exe" set "PATH=%tools%\node-v24.22.1-win-x64;%PATH%"
node "%~dp0lab.mjs"
exit /b %errorlevel%
