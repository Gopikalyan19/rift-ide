@echo off
title Rift dev server
rem Double-click this file to start the Rift frontend.
rem It adds Node to PATH itself, so it works even in terminals opened before Node was installed.

set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d "%~dp0"

if not exist node_modules (
  echo Installing packages for the first time...
  call npm.cmd install || goto :error
)

rem The backend (real files on this computer) runs in its own window
start "Rift backend" /d "%~dp0..\server" cmd /k "npm.cmd install --no-audit --no-fund && npm.cmd run dev"

echo.
echo  Laptop: http://localhost:5173
echo  Phone : use the "Network" address shown below (same Wi-Fi)
echo  Stop  : press Ctrl+C or close this window
echo.
call npm.cmd run dev -- --port 5173
goto :eof

:error
echo.
echo Something went wrong. Copy the messages above and share them.
pause
