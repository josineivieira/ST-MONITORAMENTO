-- ============================================================
-- ST Capacitação e Serviços de Logística
-- RDAO Tempo Real — schema SQLite
-- Arquivo: backend/schema.sql
-- Criado por: server.js na primeira execução (ou rode
-- manualmente: sqlite3 rdao.db < schema.sql)
-- ============================================================

PRAGMA foreign_keys = ON;

-- ---- Turnos (um por data / cliente / unidade / turno) ----
CREATE TABLE IF NOT EXISTS shifts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  date          TEXT NOT NULL,              -- AAAA-MM-DD
  client        TEXT NOT NULL,              -- TCL SEMP | Outro
  unit          TEXT NOT NULL,              -- ARCON | CD HINES | CD TUCUNARÉ | PA | Outra
  shift         TEXT NOT NULL,              -- Comercial | 2º Turno | 3º Turno
  owner_user_id INTEGER REFERENCES users(id), -- acesso que abriu este turno
  supervisor    TEXT,
  start_time    TEXT,                       -- HH:MM início da jornada
  end_time      TEXT,                       -- HH:MM término da jornada
  meta_vehicles INTEGER NOT NULL DEFAULT 0, -- meta de veículos do turno
  status        TEXT NOT NULL DEFAULT 'open', -- open | closed
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_shifts_unique
  ON shifts(date, client, unit, shift, COALESCE(owner_user_id,0));

-- ---- Efetivo por função em cada turno ----
CREATE TABLE IF NOT EXISTS headcounts (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_id  INTEGER NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  role      TEXT NOT NULL, -- Batedores | Conferentes | Bipadores | Apoios operacionais | Líderes
  planned   INTEGER NOT NULL DEFAULT 0,
  present   INTEGER NOT NULL DEFAULT 0,
  UNIQUE(shift_id, role)
);

-- ---- Carregamentos (um por contêiner / carreta) ----
CREATE TABLE IF NOT EXISTS loadings (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_id       INTEGER NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  vehicle_number TEXT NOT NULL,             -- nº do contêiner ou placa da carreta
  vehicle_type   TEXT NOT NULL DEFAULT 'Contêiner', -- Contêiner | Carreta
  dock           TEXT,                       -- nº da doca
  product        TEXT,
  qty_planned    INTEGER NOT NULL DEFAULT 0,
  qty_loaded     INTEGER NOT NULL DEFAULT 0,
  people         INTEGER NOT NULL DEFAULT 0, -- nº de colaboradores no carregamento
  available_at   TEXT,                       -- disponibilização do veículo (HH:MM)
  started_at     TEXT NOT NULL,              -- ISO local, marcado no START
  finished_at    TEXT,                       -- ISO local, marcado no CONCLUIR
  status         TEXT NOT NULL DEFAULT 'loading', -- loading | stopped | finished | interrupted
  created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ---- Paralisações (uma por intervalo e causa) ----
CREATE TABLE IF NOT EXISTS stoppages (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  loading_id      INTEGER NOT NULL REFERENCES loadings(id) ON DELETE CASCADE,
  shift_id        INTEGER NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  cause_code      TEXT NOT NULL,   -- '01' .. '25'
  people_affected INTEGER NOT NULL DEFAULT 0,
  started_at      TEXT NOT NULL,   -- ISO local
  ended_at        TEXT,            -- ISO local, NULL = parada aberta
  duration_min    INTEGER,         -- calculado no retorno (minutos)
  status          TEXT NOT NULL DEFAULT 'open', -- open | closed
  created_at      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_stoppages_shift ON stoppages(shift_id);
CREATE INDEX IF NOT EXISTS idx_stoppages_loading ON stoppages(loading_id);

-- ---- Catálogos editáveis (unidades e clientes) ----
CREATE TABLE IF NOT EXISTS catalog_items (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  kind  TEXT NOT NULL, -- unit | client
  value TEXT NOT NULL,
  UNIQUE(kind, value)
);

-- ---- Causas de paralisação (fixas, do escopo RDAO) ----
CREATE TABLE IF NOT EXISTS causes (
  code  TEXT PRIMARY KEY, -- '01' .. '25'
  label TEXT NOT NULL,
  group_name TEXT NOT NULL -- Equipamentos | Armazém e produtos | Transporte | Processos | Mão de obra | Segurança | Outras
);

-- ============================================================
-- SEMENTES — cadastros do escopo / planilha RDAO.
-- Nenhum dado operacional real: turnos, carregamentos e
-- paradas começam vazios e nascem dos apontamentos.
-- ============================================================
INSERT OR IGNORE INTO catalog_items(kind, value) VALUES
  ('unit','ARCON'), ('unit','CD HINES'), ('unit','CD TUCUNARÉ'),
  ('unit','PA'), ('unit','Outra'),
  ('client','TCL SEMP'), ('client','Outro');

INSERT OR IGNORE INTO causes(code, label, group_name) VALUES
  ('01','Falta de empilhadeira','Equipamentos'),
  ('02','Empilhadeira descarregada','Equipamentos'),
  ('03','Equipamento com defeito','Equipamentos'),
  ('04','Falta de matrim','Equipamentos'),
  ('05','Doca ocupada','Armazém e produtos'),
  ('06','Doca obstruída por produtos','Armazém e produtos'),
  ('07','Falta de produtos para carregamento','Armazém e produtos'),
  ('08','Produtos não separados','Armazém e produtos'),
  ('09','Produtos distantes da doca','Armazém e produtos'),
  ('10','Divergência de produtos','Armazém e produtos'),
  ('11','Falta de contêiner ou carreta','Transporte'),
  ('12','Aguardando manobra','Transporte'),
  ('13','Aguardando posicionamento na doca','Transporte'),
  ('14','Aguardando documentação','Processos'),
  ('15','Aguardando liberação do cliente','Processos'),
  ('16','Problema no sistema','Processos'),
  ('17','Aguardando conferência','Processos'),
  ('25','Falta de programação','Processos'),
  ('18','Falta de colaboradores','Mão de obra'),
  ('19','Equipe incompleta','Mão de obra'),
  ('20','Baixa produtividade da equipe constatada','Mão de obra'),
  ('21','Atraso da equipe','Mão de obra'),
  ('22','Interrupção por segurança','Segurança'),
  ('23','Outros motivos','Outras'),
  ('24','Causa não identificada','Outras');
