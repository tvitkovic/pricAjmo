@echo off
cd /d "%~dp0"
title pricAjmo - objava nove verzije (auto-update)
echo ================================================
echo   pricAjmo - objava nove verzije na GitHub
echo ================================================
echo.
echo Ovime objavljujes novu verziju koju korisnici
echo dobivaju AUTOMATSKI (preko auto-update-a).
echo.
echo Treba ti GitHub token (vidi: KAKO-NAPRAVITI-GITHUB-TOKEN.txt).
echo.
if "%GH_TOKEN%"=="" (
  echo Zalijepi svoj GitHub token pa pritisni Enter.
  echo ^(Zalijepi desnim klikom misa ili Ctrl+V.^)
  set /p GH_TOKEN=GitHub token: 
)
echo.
echo [1/4] Povecavam broj verzije...
call npm version patch --no-git-tag-version
if errorlevel 1 goto greska
echo.
echo [2/4] Gradim instalaciju...
call npm run dist:win -- --publish never
if errorlevel 1 goto greska
echo.
echo [3/4] Spremam promjenu na GitHub (git)...
git add -A
git commit -m "Objava nove verzije"
git push
if errorlevel 1 goto greska
echo.
echo [4/4] Objavljujem na GitHub Releases...
node objava.js
if errorlevel 1 goto greska_objava
echo.
echo ================================================
echo Gotovo! Nova verzija je objavljena. Korisnici ce je dobiti
echo automatski kad sljedeci put otvore pricAjmo.
echo ================================================
pause
exit /b 0

:greska
echo.
echo NIJE OBJAVLJENO. Korak iznad nije uspio, korisnici
echo i dalje imaju prethodnu verziju.
pause
exit /b 1

:greska_objava
echo.
echo Slanje nije dovrseno. Pokreni 5-Dovrsi-objavu.bat,
echo on salje samo ono sto nedostaje.
pause
exit /b 1
