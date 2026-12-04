@echo off
rem Refreshes data\bosses.js with this month's raid bosses. Takes about a minute.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\update-bosses.ps1"
pause
