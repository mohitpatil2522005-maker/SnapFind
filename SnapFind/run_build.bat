@echo off
set "RUST_PATH=C:\Users\mohit\.rustup\toolchains\stable-x86_64-pc-windows-msvc\bin"
set "PATH=%RUST_PATH%;%PATH%"
cd "C:\Users\mohit\Desktop\PROJECTS\SnapFind\SnapFind"
npm exec tauri build