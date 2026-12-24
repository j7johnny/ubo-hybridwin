@echo off
setlocal
rem Open a page in Firefox + official uBlock Origin, in a throwaway profile under data\compare.
rem Usage: compare-firefox.cmd [https://example.com/]
start "" "%~dp0companion\UboHybridCompanion.exe" --compare ubo-firefox %1
