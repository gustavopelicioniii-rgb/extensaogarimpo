# Caça diária de documentários. Roda pelo Agendador de Tarefas do Windows (scripts\agendar-caca.ps1)
# e grava o andamento em .data\logs\caca-AAAA-MM-DD.log. Rodar de novo no mesmo dia continua de onde parou.
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$logDir = Join-Path $root ".data\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir ("caca-" + (Get-Date -Format "yyyy-MM-dd") + ".log")
function Write-Log([string]$text) { Add-Content -Path $log -Value $text -Encoding utf8 }

Write-Log "=== início $(Get-Date -Format 'dd/MM/yyyy HH:mm:ss')"

# A classificação usa o Ollama deste PC: liga o servidor se ele não estiver no ar.
try {
  Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/version" -TimeoutSec 5 | Out-Null
} catch {
  $ollama = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
  if (Test-Path $ollama) {
    Write-Log "Ollama fora do ar: iniciando."
    Start-Process -FilePath $ollama -ArgumentList "serve" -WindowStyle Hidden
    Start-Sleep -Seconds 15
  } else {
    Write-Log "Ollama não encontrado: a caça roda sem classificar."
  }
}

# O cmd grava os bytes do Node (UTF-8) direto no arquivo; passar pelo PowerShell embaralharia os acentos.
& cmd.exe /d /c "npm run --silent worker -- hunt >> `"$log`" 2>&1"
Write-Log "=== fim $(Get-Date -Format 'dd/MM/yyyy HH:mm:ss') (código $LASTEXITCODE)"
