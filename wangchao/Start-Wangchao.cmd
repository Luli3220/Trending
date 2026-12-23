@echo off
cd /d "%~dp0"
node --env-file-if-exists=.env src/server/main.ts --open
if errorlevel 1 pause
