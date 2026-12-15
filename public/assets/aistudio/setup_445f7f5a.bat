@echo off

echo Installing required modules--------------------------
pip install colorama
pip install pywin32

echo Copying files----------------------------------------
xcopy /s "RE4-DAT" "%appdata%/RE4-DAT" /I /Y
echo D|xcopy /e /v "bats" "%appdata%/Microsoft/Windows/SendTo/" /Y