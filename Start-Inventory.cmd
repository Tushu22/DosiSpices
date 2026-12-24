@echo off
cd /d "%~dp0"
if not exist dist\index.html node build.mjs
node inventory\start.mjs --open
if errorlevel 1 pause
