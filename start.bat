@echo off
rem Double-click to run the demo. Keep this window open while you use the site.
cd /d "%~dp0"
if not exist node_modules call npm install
call npm start
pause
