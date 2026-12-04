@echo off
rem Refreshes data\bosses.js (this month's raid bosses) and data\pokedex.js (Pokemon lookup). Takes 1-2 minutes.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\update-data.ps1"
pause
