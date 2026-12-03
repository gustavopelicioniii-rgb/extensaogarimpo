# Cria (ou atualiza) a tarefa do Windows que classifica com a IA local, toda noite das 23h às 6h30, os canais
# que a caça trouxe. Não roda "atrasada" de dia (o PC fica livre e a caça das 7h não divide o Ollama).
# Para remover: Unregister-ScheduledTask -TaskName "Garimpo - classificação noturna" -Confirm:$false
param([string]$At = "23:00")

$name = "Garimpo - classificação noturna"
$script = Join-Path $PSScriptRoot "classificar-noite.ps1"
$pwsh = (Get-Command pwsh -ErrorAction SilentlyContinue).Source
if (-not $pwsh) { $pwsh = (Get-Command powershell).Source }

$action = New-ScheduledTaskAction -Execute $pwsh -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`"" -WorkingDirectory (Split-Path -Parent $PSScriptRoot)
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 8) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force `
  -Description "Classifica com a IA local (Ollama) os canais sem nicho, das 23h às 6h30 (Garimpo)." | Out-Null

$task = Get-ScheduledTask -TaskName $name
"Tarefa '$name' agendada para $At todo dia (estado: $($task.State))."
