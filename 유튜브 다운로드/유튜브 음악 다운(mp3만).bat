@echo off
chcp 65001 >nul
cd /d %~dp0

title yt-dlp
echo 다운로드할 영상의 링크를 입력해 주세요.
set /p url="URL: "

.\yt-dlp.exe ^
  -x --audio-format mp3 ^
  -o "%%(title).80s.%%(ext)s" ^
  %url%

echo mp3 다운로드 완료!
pause
