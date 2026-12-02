@echo off
rem Sol Rush needs a tiny local web server (browsers block loading 3D models from file://)
rem It opens in Chrome or Edge when available: they can read USB (Arduino) joysticks.
cd /d "%~dp0"
set "URL=http://localhost:8765/index.html"
set "BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if defined BROWSER start "" "%BROWSER%" "%URL%"
if not defined BROWSER start "" "%URL%"
python -m http.server 8765
