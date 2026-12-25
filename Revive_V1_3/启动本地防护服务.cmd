@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Node.js 22+ is required. Opening the offline demo instead.
 start "" "%~dp001_Prototype\Revive.html"
 exit /b 1
)
set "REVIVE_PORT=8787"
echo Revive 1.3 - Open http://127.0.0.1:8787/#defense after startup
node "01_Prototype\serve.mjs"
if errorlevel 1 pause

