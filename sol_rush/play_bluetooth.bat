@echo off
rem Legacy browser edition with the Bluetooth (HC-05 / HC-06) joystick:
rem opens the joystick bridge in its own window, then starts the browser game.
rem Extra arguments go to the bridge, e.g.  play_bluetooth.bat --port COM8
cd /d "%~dp0"
start "SOL RUSH Bluetooth bridge" cmd /k py bluetooth.py %*
call play_browser.bat
