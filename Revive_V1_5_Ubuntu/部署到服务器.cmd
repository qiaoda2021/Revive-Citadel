@echo off
setlocal
cd /d "%~dp0"
title Revive V1.5 on Ubuntu
echo Target: root@39.109.58.67 port 22
echo Verify the SSH host key fingerprint in your server console before trusting it.
echo Enter passwords only in the SSH prompts. They will not be displayed.
echo Only a clean Ubuntu 24.04 web server is supported. No existing sites will be overwritten.
echo Press Ctrl+C to abort, or
pause
where ssh.exe >nul 2>nul || goto failed
where scp.exe >nul 2>nul || goto failed
scp.exe -P 22 -o ConnectTimeout=15 -o ConnectionAttempts=1 -o StrictHostKeyChecking=ask revive-install.sh root@39.109.58.67:/root/revive-e2a70ad8e879.sh
if errorlevel 1 goto failed
ssh.exe -t -p 22 -o ConnectTimeout=15 -o StrictHostKeyChecking=yes root@39.109.58.67 "cd /root && echo 'e2a70ad8e87996d0eed9c3263ff119be5e776a9686fb69aaf1c30c3a0ef63264  revive-e2a70ad8e879.sh' | sha256sum -c - && bash revive-e2a70ad8e879.sh --install"
if errorlevel 1 goto failed
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop';$tmp=[IO.Path]::GetTempFileName();try{Invoke-WebRequest -UseBasicParsing -TimeoutSec 15 -MaximumRedirection 0 -Uri 'http://39.109.58.67/' -OutFile $tmp;if((Get-FileHash -LiteralPath $tmp).Hash -ne '91146123b7b93a1068932a688beda7326c47547c2c6ba3cf30b965a00aecd814'){throw 'Page hash mismatch'}}finally{[IO.File]::Delete($tmp)}"
if errorlevel 1 goto unverified
echo Verified: http://39.109.58.67/
pause
exit /b 0
:unverified
echo Local server check succeeded but public access could not be verified. Check inbound TCP 80.
pause
exit /b 2
:failed
echo Deployment not confirmed. Check the error above. Do not share your password.
pause
exit /b 1