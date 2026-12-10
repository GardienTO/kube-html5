@echo off
rem Kube en solo, sans base de donnees (pas de comptes, partie gardee dans le navigateur) : construit le site la premiere fois
rem (public/), puis lance un petit serveur web local. Il faut Node.js. Version complete en local : tools\docker (voir README.md).
cd /d "%~dp0"
set PORT=8080
where npm >nul 2>nul || (echo Node.js est necessaire : https://nodejs.org/ & pause & goto :eof)
if not exist node_modules\vite (call npm install || (pause & goto :eof))
if not exist public\index.html (call npm run build || (pause & goto :eof))
start "" http://localhost:%PORT%/
node tools\serve.mjs %PORT%
