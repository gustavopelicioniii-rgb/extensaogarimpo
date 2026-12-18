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
# Se cair (banco ou rede fora do ar), tenta de novo após 3 minutos: a caça continua do termo onde parou.
for ($tentativa = 1; $tentativa -le 4; $tentativa++) {
  & cmd.exe /d /c "npm run --silent worker -- hunt --no-classify >> `"$log`" 2>&1"
  $codigo = $LASTEXITCODE
  Write-Log "=== fim da tentativa $tentativa $(Get-Date -Format 'dd/MM/yyyy HH:mm:ss') (código $codigo)"
  if ($codigo -eq 0) { break }
  if ($tentativa -lt 4) { Start-Sleep -Seconds 180 }
}

# Transcrição grátis pela legenda do YouTube dos vídeos longos dos últimos 3 dias (yt-dlp, sem baixar vídeo).
# Para sozinha se o YouTube pedir calma; o que faltar entra na próxima rodada.
if (Get-Command yt-dlp -ErrorAction SilentlyContinue) {
  & cmd.exe /d /c "npm run --silent worker -- transcripts --days 3 --limit 400 >> `"$log`" 2>&1"
  Write-Log "=== transcrições $(Get-Date -Format 'dd/MM/yyyy HH:mm:ss') (código $LASTEXITCODE)"
} else {
  Write-Log "yt-dlp não encontrado: transcrições puladas."
}

# Miniaturas dos vídeos de destaque novos viram vetor visual (CLIP no PC, grátis) para a busca de capas parecidas.
& cmd.exe /d /c "npm run --silent worker -- thumbs --limit 3000 >> `"$log`" 2>&1"
Write-Log "=== miniaturas $(Get-Date -Format 'dd/MM/yyyy HH:mm:ss') (código $LASTEXITCODE)"

# Conta quantos canais da base são parecidos com cada um. As listas do painel só leem esse número.
& cmd.exe /d /c "npm run --silent worker -- similar-counts >> `"$log`" 2>&1"
Write-Log "=== parecidos $(Get-Date -Format 'dd/MM/yyyy HH:mm:ss') (código $LASTEXITCODE)"

# Idioma de cada canal (rótulo ou áudio dos vídeos). Os filtros de idioma do painel só leem esse valor.
& cmd.exe /d /c "npm run --silent worker -- channel-languages >> `"$log`" 2>&1"
Write-Log "=== idiomas $(Get-Date -Format 'dd/MM/yyyy HH:mm:ss') (código $LASTEXITCODE)"
