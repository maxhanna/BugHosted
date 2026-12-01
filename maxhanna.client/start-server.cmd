@echo off
REM -----------------------------------------------------------------------------
REM start-server.cmd
REM Cleans the ./dist folder and starts start-frontend-launcher.js
REM Runs from the client directory to ensure relative paths resolve.
REM
REM Anything that stops the launcher unexpectedly writes a report to
REM   ..\Crash Reports\crash-<timestamp>-<source>.txt
REM The reports themselves come from crash-report.js (uncaught errors, signals,
REM unexpected exit codes, and sessions that died too hard to run any handler).
REM -----------------------------------------------------------------------------
setlocal EnableExtensions

REM Ensure we are in the folder where this script lives (the client dir)
pushd "%~dp0"

set "CLIENT_DIR=%CD%"
set "CRASH_DIR=%CLIENT_DIR%\..\Crash Reports"

REM Set a cool console color and title
title BugHosted Launcher
color 0A

REM Show current directory and Node presence (helpful diagnostics)
echo [start-server.cmd] Working directory: %CD%
where node >nul 2>&1
if errorlevel 1 (
  echo [start-server.cmd] ERROR: 'node' not found on PATH.
  echo Please install Node.js or add it to PATH. You can also hardcode the path below.
  call :write_crash "node was not found on PATH, so the launcher never started." "9009"
  goto :end
)

REM Clean the dist folder using Node (cross-platform, handles read-only files with force)
echo [start-server.cmd] Removing 'dist'...
node -e "require('fs').rmSync('dist',{recursive:true,force:true})"
if errorlevel 1 echo [start-server.cmd] WARNING: could not remove 'dist' (code %ERRORLEVEL%); the build runs anyway.

REM Start the launcher in the foreground
echo [start-server.cmd] Starting 'start-frontend-launcher.js'...
node start-frontend-launcher.js
set "LAUNCH_CODE=%ERRORLEVEL%"
echo [start-server.cmd] Launcher exited with code %LAUNCH_CODE%.

REM -1073741510 is the OS code for a console Ctrl+C / close during startup,
REM which is a deliberate stop rather than a crash.
if "%LAUNCH_CODE%"=="-1073741510" (
  echo [start-server.cmd] Stopped from the console; no crash report.
  goto :end
)
if not "%LAUNCH_CODE%"=="0" (
  call :write_crash "start-frontend-launcher.js exited with code %LAUNCH_CODE%." "%LAUNCH_CODE%"
  echo.
  echo [start-server.cmd] Crash details (if any) are in "%CRASH_DIR%".
  echo [start-server.cmd] Press any key to close this window.
  pause >nul
)

:end
REM Restore default colors (optional)
color 07
popd
endlocal
exit /b 0

REM -----------------------------------------------------------------------------
REM :write_crash  "<reason>" "<exit code>"
REM crash-report.js formats the report; if node itself cannot run (missing,
REM broken, blocked) a plain text report is written here instead, so the window
REM still leaves evidence behind.
REM -----------------------------------------------------------------------------
:write_crash
setlocal EnableExtensions
set "REASON=%~1"
set "CODE=%~2"
if "%CODE%"=="" set "CODE=0"

node "%CLIENT_DIR%\crash-report.js" --source "start-server.cmd" --reason "%REASON%" --exit-code "%CODE%" --cwd "%CLIENT_DIR%" --client "%CLIENT_DIR%" --skip-if-recent 120
if not errorlevel 1 (
  endlocal
  exit /b 0
)

if not exist "%CRASH_DIR%" mkdir "%CRASH_DIR%"
set "TS="
for /f "usebackq delims=" %%t in (`powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm-ss"`) do set "TS=%%t"
if "%TS%"=="" set "TS=unknown-time"
(
  echo === BugHosted crash report ===
  echo Kind:         launcher
  echo Reason:       %REASON%
  echo Time:         %DATE% %TIME%
  echo Exit code:    %CODE%
  echo Folder:       %CLIENT_DIR%
  echo Node:         could not run crash-report.js
  echo.
  echo The launcher window closed before anything else could be captured.
) > "%CRASH_DIR%\crash-%TS%-start-server.txt"
endlocal
exit /b 0
