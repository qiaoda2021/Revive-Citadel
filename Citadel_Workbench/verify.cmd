@echo off
setlocal
set "tools=%USERPROFILE%\revive-tools"
if exist "%tools%\node-v24.22.1-win-x64\node.exe" set "PATH=%tools%\node-v24.22.1-win-x64;%PATH%"
if exist "%tools%\node_modules\playwright" set "NODE_PATH=%tools%\node_modules;%NODE_PATH%"
pushd "%~dp0" || exit /b 1
node build.mjs && node --test build.test.cjs model.test.cjs workspace.test.cjs legacy.test.cjs
set "result=%errorlevel%"
popd
exit /b %result%
