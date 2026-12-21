@echo off
setlocal
cd /d "%~dp0"
title pricAjmo - dovrsi objavu
echo ================================================
echo   pricAjmo - dovrsi prekinutu objavu
echo ================================================
echo.
echo Salje na GitHub samo datoteke koje nedostaju
echo zadnjoj verziji. Ne gradi novu verziju.
echo.
if "%GH_TOKEN%"=="" (
  echo Zalijepi svoj GitHub token pa pritisni Enter.
  echo ^(Zalijepi desnim klikom misa ili Ctrl+V.^)
  set /p GH_TOKEN=GitHub token: 
)
echo.
node objava.js
echo.
pause
