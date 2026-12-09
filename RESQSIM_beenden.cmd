@echo off
title MJ_RESQSIM beenden
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-resqsim.ps1" %*
timeout /t 4 >nul
