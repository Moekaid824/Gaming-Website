@echo off
setlocal
cd /d "%~dp0"
node -e "if(Number(process.versions.node.split('.')[0]) < 24) process.exit(1)"
if errorlevel 1 (
 echo Install Node.js 24 LTS from https://nodejs.org/ then run this file again.
 pause
 exit /b 1
)
if not exist node_modules\parse5\package.json (
 echo Installing dependencies. Internet access is required on first run.
 call npm.cmd ci --include=dev --no-audit --no-fund
 if errorlevel 1 goto failed
)
echo Wait for GamingDen ready, then open http://localhost:3000
call npm.cmd start
if errorlevel 1 goto failed
exit /b 0
:failed
echo Startup failed. Please copy the error above.
pause
exit /b 1
