@echo off
rem NHITW report: one-click update. Shows a preview first; press a key to update.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1"
if errorlevel 1 goto end
pause >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1" --go
:end
echo.
pause
