@echo off
rem NHITW report: first-time setup on a new PC. Asks for the shared folder and confirms before changing anything.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"
echo.
pause
