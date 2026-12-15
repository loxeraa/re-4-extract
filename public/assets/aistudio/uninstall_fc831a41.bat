@echo off
echo Deleting Files
del "%appdata%\Microsoft\Windows\SendTo\DAT - extract.bat"
del "%appdata%\Microsoft\Windows\SendTo\DAT - pack DAT (big).bat"
del "%appdata%\Microsoft\Windows\SendTo\DAT - pack DAT (little).bat"
del "%appdata%\Microsoft\Windows\SendTo\DAT - pack GCA.bat"
rmdir /S /Q "%appdata%/RE4-DAT"
