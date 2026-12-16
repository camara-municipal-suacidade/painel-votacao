-- Esquema do Plenário digital. Idempotente: pode rodar a cada inicialização.

CREATE TABLE IF NOT EXISTS config (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vereadores (
  id          SERIAL PRIMARY KEY,
  nome        TEXT NOT NULL,
  partido     TEXT NOT NULL,
  foto        TEXT,                       -- data URL (JPEG/PNG) opcional
  presidente  BOOLEAN NOT NULL DEFAULT FALSE,
  ativo       BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS um_presidente ON vereadores (presidente) WHERE presidente AND ativo;

CREATE TABLE IF NOT EXISTS usuarios (
  id           SERIAL PRIMARY KEY,
  nome         TEXT NOT NULL,
  login        TEXT NOT NULL UNIQUE,
  senha_hash   TEXT NOT NULL,
  papel        TEXT NOT NULL CHECK (papel IN ('admin','mesa','vereador')),
  vereador_id  INTEGER REFERENCES vereadores(id),
  ativo        BOOLEAN NOT NULL DEFAULT TRUE,
  trocar_senha BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS um_usuario_por_vereador ON usuarios (vereador_id) WHERE vereador_id IS NOT NULL AND ativo;

CREATE TABLE IF NOT EXISTS sessoes (
  id           SERIAL PRIMARY KEY,
  titulo       TEXT NOT NULL,
  data         DATE NOT NULL,
  status       TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','encerrada')),
  aberta_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
  encerrada_em TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uma_sessao_aberta ON sessoes ((1)) WHERE status = 'aberta';

CREATE TABLE IF NOT EXISTS materias (
  id         SERIAL PRIMARY KEY,
  sessao_id  INTEGER NOT NULL REFERENCES sessoes(id),
  numero     TEXT NOT NULL,
  ementa     TEXT NOT NULL,
  ordem      INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','votacao','aprovado','rejeitado','retirado'))
);

CREATE TABLE IF NOT EXISTS presencas (
  sessao_id     INTEGER NOT NULL REFERENCES sessoes(id),
  vereador_id   INTEGER NOT NULL REFERENCES vereadores(id),
  presente      BOOLEAN NOT NULL,
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (sessao_id, vereador_id)
);

CREATE TABLE IF NOT EXISTS votacoes (
  id            SERIAL PRIMARY KEY,
  sessao_id     INTEGER NOT NULL REFERENCES sessoes(id),
  materia_id    INTEGER NOT NULL REFERENCES materias(id),
  quorum        TEXT NOT NULL CHECK (quorum IN ('simples','absoluta','dois_tercos')),
  secreta       BOOLEAN NOT NULL DEFAULT FALSE,
  status        TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','encerrada','anulada')),
  aberta_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
  encerrada_em  TIMESTAMPTZ,
  total_membros INTEGER,
  presentes     INTEGER,
  sim           INTEGER,
  nao           INTEGER,
  abstencao     INTEGER,
  resultado     TEXT CHECK (resultado IN ('aprovado','rejeitado')),
  motivo        TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uma_votacao_aberta ON votacoes ((1)) WHERE status = 'aberta';

-- Votos são gravados uma única vez e nunca alterados.
CREATE TABLE IF NOT EXISTS votos (
  votacao_id    INTEGER NOT NULL REFERENCES votacoes(id),
  vereador_id   INTEGER NOT NULL REFERENCES vereadores(id),
  voto          TEXT NOT NULL CHECK (voto IN ('sim','nao','abs')),
  desempate     BOOLEAN NOT NULL DEFAULT FALSE,
  usuario_id    INTEGER REFERENCES usuarios(id),
  registrado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip            TEXT,
  PRIMARY KEY (votacao_id, vereador_id)
);

CREATE OR REPLACE FUNCTION votos_imutaveis() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Registros de votos e de auditoria não podem ser alterados nem apagados';
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS votos_sem_update ON votos;
CREATE TRIGGER votos_sem_update BEFORE UPDATE OR DELETE ON votos
  FOR EACH ROW EXECUTE FUNCTION votos_imutaveis();

-- Trilha de auditoria encadeada por hash: alterar uma linha quebra a cadeia.
CREATE TABLE IF NOT EXISTS auditoria (
  id          BIGSERIAL PRIMARY KEY,
  quando      TIMESTAMPTZ NOT NULL DEFAULT now(),
  usuario_id  INTEGER REFERENCES usuarios(id),
  acao        TEXT NOT NULL,
  detalhes    JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip          TEXT,
  hash_ant    TEXT NOT NULL,
  hash        TEXT NOT NULL
);
DROP TRIGGER IF EXISTS auditoria_sem_update ON auditoria;
CREATE TRIGGER auditoria_sem_update BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH ROW EXECUTE FUNCTION votos_imutaveis();
