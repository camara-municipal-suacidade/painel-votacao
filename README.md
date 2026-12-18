# Plenário digital

Sistema web de gestão de plenário e votação eletrônica para câmaras municipais.

- **Telão ao vivo** (`/painel`): vereadores com presença e voto, matéria em votação, placar e resultado em tempo real. Não exige login.
- **Presidência** (`/mesa`): abre e encerra sessões, monta a pauta, controla presença, abre, encerra e anula votações (maioria simples, absoluta ou dois terços, nominal ou secreta).
- **Votar** (`/vereador`): tela para o tablet de cada vereador, com login próprio. Registra presença e voto (SIM, NÃO, ABSTENÇÃO). O presidente vota só para desempatar.
- **Relatórios** (`/relatorios`): resultado de cada votação com os votos nominais, filtro por sessão e exportação em CSV.
- **Administração** (`/admin`): cadastro de vereadores (com foto e login), usuários da mesa, nome, brasão e cores da câmara, e trilha de auditoria. Só o administrador muda brasão e cores.

## Segurança e auditoria

- Cada vereador entra com login e senha próprios; senhas guardadas com bcrypt e troca obrigatória no primeiro acesso.
- Cada voto é gravado uma única vez, com data, hora, usuário e IP. O banco recusa qualquer alteração ou exclusão de votos.
- Toda ação (login, presença, abertura, voto, encerramento, anulação, cadastros) entra numa trilha de auditoria encadeada por hash. O botão **Verificar integridade** confirma que nenhum registro foi alterado.
- Votação secreta: o telão mostra só "Votou" e os relatórios não revelam votos nominais.
- Limite de tentativas de login (5 erros bloqueiam por 5 minutos).

## Instalação

Passo a passo simples (Windows e Linux): veja **COMO-INSTALAR.txt**. Windows: clique duas vezes em `INSTALAR-WINDOWS.bat`. Linux: `sudo bash instalacao/instalar-linux.sh`.

## Instalação manual com Docker (VPS ou computador da câmara)

Requisitos: Docker e Docker Compose.

```bash
cp .env.example .env      # edite as senhas
docker compose up -d --build
docker compose logs app   # mostra o login do administrador inicial
```

Acesse `http://IP-DO-SERVIDOR:3000`. Para dados fictícios de demonstração (9 vereadores, logins `ver1` a `ver9`, senha `demo12345`):

```bash
docker compose exec app node src/seed.js --demo
```

### Na internet (VPS)

Coloque um proxy reverso com HTTPS na frente (Caddy ou Nginx com Let's Encrypt) e use `COOKIE_SECURE=true` e `TRUST_PROXY=true` no `.env`. O proxy precisa repassar WebSocket (`/socket.io/`).

### Na rede local da câmara

Rode num computador ligado ao roteador do plenário. Os tablets e o telão acessam pelo IP desse computador, sem depender de internet durante a sessão. Faça backup do banco regularmente:

```bash
docker compose exec db pg_dump -U camara camara > backup-$(date +%F).sql
```

## Desenvolvimento

```bash
npm install
DATABASE_URL=postgres://usuario:senha@localhost:5432/camara JWT_SECRET=dev npm start
TEST_DATABASE_URL=postgres://usuario:senha@localhost:5432/camara_teste npm test
```

O teste de ponta a ponta apaga e recria o banco indicado em `TEST_DATABASE_URL`.

## Estrutura

- `src/server.js`: API REST e tempo real (Socket.IO)
- `src/estado.js`: estado do plenário e regras de quórum
- `src/schema.sql`: tabelas, travas de imutabilidade
- `src/db.js`: conexão e trilha de auditoria
- `public/`: telas (HTML, CSS e JavaScript sem framework)
