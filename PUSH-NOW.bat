@echo off
setlocal
title PDFdukan - Push to GitHub (goes live on Hostinger)
cd /d "%~dp0"

rem ---- Find git: PATH first, then the usual install folders ----
set "G="
where git >nul 2>&1 && set "G=git"
if not defined G if exist "%ProgramFiles%\Git\cmd\git.exe" set "G=%ProgramFiles%\Git\cmd\git.exe"
if not defined G if exist "%LocalAppData%\Programs\Git\cmd\git.exe" set "G=%LocalAppData%\Programs\Git\cmd\git.exe"
if not defined G for /d %%D in ("%LocalAppData%\GitHubDesktop\app-*") do if exist "%%D\resources\app\git\cmd\git.exe" set "G=%%D\resources\app\git\cmd\git.exe"
if not defined G (
  echo.
  echo  Git is not installed on this PC.
  echo  Install it from https://git-scm.com/download/win  ^(Next, Next, Finish^)
  echo  then run this file again.
  start "" "https://git-scm.com/download/win"
  pause
  exit /b 1
)

if not exist tmp\push mkdir tmp\push

echo.
echo ===== Changed files =====
"%G%" -c safe.directory=* status -s
echo.

"%G%" -c safe.directory=* status --porcelain > tmp\push\changes.txt
for %%A in (tmp\push\changes.txt) do set SIZE=%%~zA
if "%SIZE%"=="0" (
  echo Nothing new to commit. Pushing any older commits...
  goto push
)

set /p OK=These files will go LIVE on pdfdukan.com. Continue? (y/n):
if /i not "%OK%"=="y" (
  echo Cancelled. Nothing was pushed.
  pause
  exit /b 0
)

set "MSG="
set /p MSG=Short note for this update (Enter = date only):
if not defined MSG set "MSG=Site update %date% %time:~0,5%"

"%G%" -c safe.directory=* add -A
"%G%" -c safe.directory=* commit -m "%MSG%"

:push
echo.
echo Pushing to GitHub... approve the GitHub sign-in window if it appears.
"%G%" -c safe.directory=* -c credential.interactive=true push origin main > tmp\push\push2.log 2>&1
set ERR=%ERRORLEVEL%
type tmp\push\push2.log
echo EXIT=%ERR% >> tmp\push\push2.log
"%G%" -c safe.directory=* status -sb --untracked-files=no >> tmp\push\push2.log 2>&1
echo.
if "%ERR%"=="0" (
  echo  DONE - pushed. Hostinger will deploy in a few minutes.
) else (
  echo  PUSH FAILED - see the message above ^(also saved in tmp\push\push2.log^).
)
pause
