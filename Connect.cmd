@echo off
setlocal
chcp 65001 >nul
title Revive - Connect
pushd "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_USE_ENV_PROXY=0"
set "NODE_BIN=node.exe"
if exist ".\runtime\node.exe" set "NODE_BIN=.\runtime\node.exe"
"%NODE_BIN%" Revive_Defense\onboarding\center\server.mjs --open
set "rc=%ERRORLEVEL%"
popd
if not "%rc%"=="0" pause
exit /b %rc%
