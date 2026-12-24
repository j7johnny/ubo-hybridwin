@echo off
setlocal
rem Open a page in Google Chrome + official uBO Lite, in a throwaway profile under data\compare.
rem Usage: compare-ubol.cmd [https://example.com/]
start "" "%~dp0companion\UboHybridCompanion.exe" --compare ubol %1
