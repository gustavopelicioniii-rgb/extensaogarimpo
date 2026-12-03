# Classificação noturna: a IA local (Ollama) rotula os canais que ainda não têm nicho, um por vez, até 6h30,
# para não disputar o PC com a caça diária das 7h. Roda pelo Agendador (scripts\agendar-classificacao.ps1)
# e grava o andamento em .data\logs\classificacao-AAAA-MM-DD.log.
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$logDir = Join-Path $root ".data\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir ("classificacao-" + (Get-Date -Format "yyyy-MM-dd") + ".log")
function Write-Log([string]$text) { Add-Content -Path $log -Value $text -Encoding utf8 }

# Para às 6h30 da manhã seguinte (ou do mesmo dia, se começou depois da meia-noite).
$fim = (Get-Date).Date.AddHours(6.5)
if ((Get-Date) -ge $fim) { $fim = $fim.AddDays(1) }
$minutos = [int][Math]::Floor(($fim - (Get-Date)).TotalMinutes)
if ($minutos -lt 10) { Write-Log "Menos de 10 minutos até 6h30: nada a fazer."; exit 0 }

Write-Log "=== início $(Get-Date -Format 'dd/MM/yyyy HH:mm:ss') · até $($fim.ToString('dd/MM HH:mm')) ($minutos minutos)"

try {
  Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/version" -TimeoutSec 5 | Out-Null
} catch {
  $ollama = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
  if (-not (Test-Path $ollama)) { Write-Log "Ollama não encontrado: nada a classificar."; exit 1 }
  Write-Log "Ollama fora do ar: iniciando."
  Start-Process -FilePath $ollama -ArgumentList "serve" -WindowStyle Hidden
  Start-Sleep -Seconds 15
}

# O cmd grava os bytes do Node (UTF-8) direto no arquivo; passar pelo PowerShell embaralharia os acentos.
& cmd.exe /d /c "npm run --silent worker -- ai classify --limit 2000 --minutes $minutos >> `"$log`" 2>&1"
# Junta nos nichos-mãe qualquer nicho que tenha entrado fora do catálogo (ex.: escolhido à mão no painel).
& cmd.exe /d /c "npm run --silent worker -- ai niches >> `"$log`" 2>&1"
Write-Log "=== fim $(Get-Date -Format 'dd/MM/yyyy HH:mm:ss') (código $LASTEXITCODE)"
