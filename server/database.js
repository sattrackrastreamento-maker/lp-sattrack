const Database = require('better-sqlite3');
const path     = require('path');

// Banco de dados na raiz do projeto
const db = new Database(path.join(__dirname, '..', 'sattrack.db'));

// Ativa WAL mode para melhor performance
db.pragma('journal_mode = WAL');

// ── Tabela de leads ──────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS leads (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    nome           TEXT    NOT NULL,
    email          TEXT    NOT NULL,
    modelo_veiculo TEXT    NOT NULL,
    ano_veiculo    TEXT    NOT NULL,
    data_hora      TEXT    NOT NULL  -- ISO 8601 UTC
  );
`);

// ── Tabela de configurações (chave/valor) ────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS config (
    chave TEXT PRIMARY KEY,
    valor TEXT NOT NULL
  );
`);

// Valor padrão do vídeo (inserido apenas se ainda não existir)
db.prepare(`
  INSERT OR IGNORE INTO config (chave, valor)
  VALUES ('video_url', 'https://www.youtube.com/embed/ydvgz3eCYuc')
`).run();

module.exports = db;
