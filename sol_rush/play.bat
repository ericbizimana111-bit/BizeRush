@echo off
setlocal
cd /d "%~dp0"

cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
if errorlevel 1 (
  echo CMake configuration failed. Check the build requirements in README.md.
  pause
  exit /b 1
)

cmake --build build --config Release
if errorlevel 1 (
  echo Native build failed.
  pause
  exit /b 1
)

if exist "build\Release\sol_rush.exe" (
  start "" "build\Release\sol_rush.exe"
) else if exist "build\sol_rush.exe" (
  start "" "build\sol_rush.exe"
) else (
  echo The build completed but sol_rush.exe was not found.
  pause
  exit /b 1
)
