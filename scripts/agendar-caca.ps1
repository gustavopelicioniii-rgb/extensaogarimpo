# Cria (ou atualiza) a tarefa do Windows que roda a caça diária de documentários às 7h.
# Se o PC estiver desligado ou dormindo nesse horário, a tarefa roda assim que ele voltar.
# Para remover: Unregister-ScheduledTask -TaskName "Garimpo - caça diária de documentários" -Confirm:$false
param([string]$At = "07:00")

$name = "Garimpo - caça diária de documentários"
$script = Join-Path $PSScriptRoot "caca-diaria.ps1"
$pwsh = (Get-Command pwsh -ErrorAction SilentlyContinue).Source
if (-not $pwsh) { $pwsh = (Get-Command powershell).Source }

$action = New-ScheduledTaskAction -Execute $pwsh -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`"" -WorkingDirectory (Split-Path -Parent $PSScriptRoot)
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 10) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force `
  -Description "Busca canais e vídeos de documentário em 6 idiomas até gastar a cota do YouTube do dia (Garimpo)." | Out-Null

$task = Get-ScheduledTask -TaskName $name
"Tarefa '$name' agendada para $At todo dia (estado: $($task.State))."
