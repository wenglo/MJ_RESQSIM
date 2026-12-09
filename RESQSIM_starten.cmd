@echo off
title MJ_RESQSIM
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-resqsim.ps1" %*
if errorlevel 1 pause
