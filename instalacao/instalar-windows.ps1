# Instalador do Plenario digital para Windows 10/11.
# Requer o Docker Desktop instalado e aberto.
$ErrorActionPreference = 'Continue'   # comandos do docker escrevem progresso no stderr
function Pausar { Read-Host 'Pressione ENTER para fechar' | Out-Null }
# Mantem a janela aberta se acontecer qualquer erro, para a mensagem poder ser lida.
trap { Write-Host ''; Write-Host "ERRO: $_" -ForegroundColor Red; Write-Host 'Tire um print desta tela e envie para o suporte.'; Pausar; exit 1 }
Set-Location (Join-Path $PSScriptRoot '..')

Write-Host '==> Verificando o Docker Desktop...'
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Write-Host ''
  Write-Host 'O Docker Desktop nao esta instalado.' -ForegroundColor Yellow
  Write-Host 'Baixe em https://www.docker.com/products/docker-desktop/ , instale, reinicie o computador,'
  Write-Host 'abra o Docker Desktop e depois rode este instalador de novo.'
  Start-Process 'https://www.docker.com/products/docker-desktop/'
  Pausar; exit 1
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Host 'O Docker Desktop esta instalado mas nao esta aberto. Abra o Docker Desktop, espere ficar verde e rode de novo.' -ForegroundColor Yellow
  Pausar; exit 1
}

$novo = $false
if (-not (Test-Path '.env')) {
  Write-Host '==> Gerando senhas do sistema...'
  function Gen($n) { -join ((48..57) + (65..90) + (97..122) | Get-Random -Count $n | ForEach-Object { [char]$_ }) }
  $adm = Gen 12
  @(
    "DB_SENHA=$(Gen 24)",
    "JWT_SECRET=$(Gen 48)",
    'ADMIN_LOGIN=admin',
    "ADMIN_SENHA=$adm",
    'PORTA=80',
    'COOKIE_SECURE=false',
    'TRUST_PROXY=false'
  ) | Set-Content -Encoding ascii '.env'
  $novo = $true
}

Write-Host '==> Montando e iniciando o sistema (a primeira vez leva alguns minutos)...'
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { Write-Host 'Falha ao iniciar. Veja a mensagem acima.' -ForegroundColor Red; Pausar; exit 1 }

# Libera a porta 80 no firewall para tablets e telao da rede local
try { New-NetFirewallRule -DisplayName 'Plenario digital' -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow -ErrorAction SilentlyContinue | Out-Null } catch {}

$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254*' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -First 1).IPAddress
Write-Host ''
Write-Host '============================================================' -ForegroundColor Green
Write-Host ' Plenario digital instalado!'
Write-Host " Endereco para tablets e telao:  http://$ip"
Write-Host " Telao:                          http://$ip/painel"
if ($novo) {
  $s = (Get-Content '.env' | Where-Object { $_ -like 'ADMIN_SENHA=*' }) -replace 'ADMIN_SENHA=', ''
  Write-Host ' Login do administrador:         admin'
  Write-Host " Senha do administrador:         $s"
  Write-Host ' ANOTE ESTA SENHA. Ela sera trocada no primeiro acesso.'
}
Write-Host ' Deixe o Docker Desktop configurado para abrir junto com o Windows.'
Write-Host '============================================================' -ForegroundColor Green
Start-Process "http://localhost"
Pausar
