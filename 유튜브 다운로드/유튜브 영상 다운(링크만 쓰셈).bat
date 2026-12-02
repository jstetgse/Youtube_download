@echo off
cd /d %~dp0

title yt-dlp
echo 다운로드할 영상의 링크를 입력해 주세요.
set /p url="URL: "
.\yt-dlp.exe -f bv[ext=mp4]+ba[ext=m4a] -o "%%(title)s.%%(ext)s" %url%

pause