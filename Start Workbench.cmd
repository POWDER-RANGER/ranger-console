@echo off
node "%~dp0server\managed-launch.mjs"
if errorlevel 1 pause
