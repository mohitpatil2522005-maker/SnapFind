@echo off
set "PATH=%PATH%;C:\Users\mohit\.rustup\toolchains\stable-x86_64-pc-windows-msvc\bin"
cargo --version
cargo check --version