@echo off
rem Runs foundry.ps1 for this one call only (does not change your PC's PowerShell security settings).
rem Usage:  foundry.cmd forge test      (from PowerShell: .\foundry.cmd forge test)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0foundry.ps1" %*
exit /b %ERRORLEVEL%
