# Faz uma copia de seguranca do banco de dados na pasta backups\.
Set-Location (Join-Path $PSScriptRoot '..')
New-Item -ItemType Directory -Force backups | Out-Null
$arq = "backups\plenario-$(Get-Date -Format 'yyyy-MM-dd_HH-mm').sql"
docker compose exec -T db pg_dump -U camara camara | Set-Content -Encoding utf8 $arq
Write-Host "Backup salvo em $arq"
Read-Host 'Pressione ENTER para fechar' | Out-Null
