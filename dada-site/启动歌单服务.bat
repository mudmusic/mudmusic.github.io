@echo off
chcp 65001 >nul
cd /d "C:\Users\Administrator\Doubao\chats\2026-12-15\new-chat\dada-site"
echo.
echo   Dada 歌单 本地服务已启动
echo   本机打开:   http://127.0.0.1:8000
echo   手机打开:   http://192.168.1.33:8000
echo   手机需连同一个 WiFi
echo.
echo   关闭本窗口即停止服务
echo.
python -m http.server 8000 --bind 0.0.0.0
pause
