@echo off
setlocal
chcp 65001 >nul
title Revive - Doctor
pushd "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_COMPILE_CACHE="
set "NODE_DISABLE_COMPILE_CACHE=1"
set "NODE_BIN=node.exe"
if exist ".\runtime\node.exe" set "NODE_BIN=.\runtime\node.exe"
if not exist "Revive_Defense\ready\start.mjs" goto incomplete
"%NODE_BIN%" Revive_Defense\ready\start.mjs doctor
set "rc=%ERRORLEVEL%"
if "%rc%"=="9009" goto incomplete
goto finish
:incomplete
echo Please extract the full package, or install Node.js 24 for source builds.
set "rc=1"
:finish
popd
pause
exit /b %rc%
