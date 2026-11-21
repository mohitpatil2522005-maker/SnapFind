@echo off
set "RUSTUP_PATH=%APPDATA%\..\Local\Programs\rustup\bin"
set "PATH=%RUSTUP_PATH%;%PATH%"
cargo --version
rustup show