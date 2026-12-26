@echo off
setlocal
set "tools=%USERPROFILE%\revive-tools"
if exist "%tools%\node-v24.22.1-win-x64\node.exe" set "PATH=%tools%\node-v24.22.1-win-x64;%PATH%"
pushd "%~dp0" || exit /b 1
node --test access-log.test.mjs policy.test.mjs defend.test.mjs workspace.test.mjs control.test.mjs history.test.mjs feed.test.mjs standalone\agent.test.mjs standalone\https-agent.test.mjs
set "result=%errorlevel%"
popd
exit /b %result%
