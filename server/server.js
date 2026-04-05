const express = require('express');
const session = require('express-session');
const path    = require('path');
const XLSX    = require('xlsx');
const db      = require('./database');

const app  = express();
const ROOT = path.join(__dirname, '..');
const PORT = process.env.PORT || 3000;

// ── Credenciais admin (trocar em produção) ────────────────────────────────────
const ADMIN_USER = 'admin';
const ADMIN_PASS = '123456';

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: 'sattrack-secret-2025-xk9!',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 } // 24 horas
}));

// Servir arquivos estáticos (raiz do projeto),
// exceto /admin e /server que têm rotas próprias
app.use((req, res, next) => {
  const blocked = ['/admin', '/server', '/node_modules'];
  if (blocked.some(b => req.path === b || req.path.startsWith(b + '/'))) {
    return next();
  }
  express.static(ROOT)(req, res, next);
});

// ── Guard: autenticação obrigatória ──────────────────────────────────────────
function requireAuth(req, res, next) {
  if (req.session && req.session.admin === true) return next();
  // API: retorna 401
  if (req.path.startsWith('/api/')) return res.status(401).json({ ok: false, mensagem: 'Não autenticado.' });
  // Página: redireciona pro login
  res.redirect('/admin/login');
}

// ── Converte qualquer URL do YouTube para embed ───────────────────────────────
function toEmbedUrl(url) {
  url = (url || '').trim();
  // Já é embed
  if (url.includes('youtube.com/embed/')) return url;
  // youtu.be/ID
  const m1 = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
  if (m1) return `https://www.youtube.com/embed/${m1[1]}`;
  // youtube.com/watch?v=ID
  const m2 = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  if (m2) return `https://www.youtube.com/embed/${m2[1]}`;
  return url; // devolve como veio
}

// ─────────────────────────────────────────────────────────────────────────────
// ROTAS ADMIN (páginas HTML)
// ─────────────────────────────────────────────────────────────────────────────

app.get('/admin', (req, res) => res.redirect('/admin/login'));

// Login — público
app.get('/admin/login', (req, res) => {
  if (req.session && req.session.admin) return res.redirect('/admin/dashboard');
  res.sendFile(path.join(ROOT, 'admin', 'login.html'));
});

// Dashboard — protegido
app.get('/admin/dashboard', requireAuth, (req, res) => {
  res.sendFile(path.join(ROOT, 'admin', 'dashboard.html'));
});

// ─────────────────────────────────────────────────────────────────────────────
// ROTAS DE AUTENTICAÇÃO
// ─────────────────────────────────────────────────────────────────────────────

// POST /login
app.post('/login', (req, res) => {
  const { usuario, senha } = req.body;
  if (usuario === ADMIN_USER && senha === ADMIN_PASS) {
    req.session.admin = true;
    return res.json({ ok: true });
  }
  res.status(401).json({ ok: false, mensagem: 'Usuário ou senha inválidos.' });
});

// POST /logout
app.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// GET /api/auth/check — usado pelo dashboard para verificar sessão
app.get('/api/auth/check', (req, res) => {
  res.json({ autenticado: !!(req.session && req.session.admin) });
});

// ─────────────────────────────────────────────────────────────────────────────
// ROTAS DE LEADS
// ─────────────────────────────────────────────────────────────────────────────

// POST /api/leads — salvar lead (público, chamado pela landing page)
app.post('/api/leads', (req, res) => {
  const { nome, email, modelo_veiculo, ano_veiculo } = req.body;

  if (!nome || !email || !modelo_veiculo || !ano_veiculo) {
    return res.status(400).json({ ok: false, mensagem: 'Todos os campos são obrigatórios.' });
  }

  const data_hora = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO leads (nome, email, modelo_veiculo, ano_veiculo, data_hora)
      VALUES (?, ?, ?, ?, ?)
    `).run(nome.trim(), email.trim(), modelo_veiculo.trim(), ano_veiculo.trim(), data_hora);

    res.json({ ok: true });
  } catch (err) {
    console.error('[leads] Erro ao salvar:', err.message);
    res.status(500).json({ ok: false, mensagem: 'Erro interno ao salvar.' });
  }
});

// GET /api/leads — listar leads com filtros (protegido)
app.get('/api/leads', requireAuth, (req, res) => {
  const { data_inicio, data_fim, hora_inicio, hora_fim } = req.query;

  let sql    = 'SELECT * FROM leads WHERE 1=1';
  const params = [];

  if (data_inicio) { sql += ' AND date(data_hora) >= ?'; params.push(data_inicio); }
  if (data_fim)    { sql += ' AND date(data_hora) <= ?'; params.push(data_fim); }
  if (hora_inicio) { sql += " AND strftime('%H:%M', data_hora) >= ?"; params.push(hora_inicio); }
  if (hora_fim)    { sql += " AND strftime('%H:%M', data_hora) <= ?"; params.push(hora_fim); }

  sql += ' ORDER BY id DESC';

  const leads = db.prepare(sql).all(...params);
  res.json(leads);
});

// GET /api/leads/export — exportar Excel (protegido)
app.get('/api/leads/export', requireAuth, (req, res) => {
  const { data_inicio, data_fim, hora_inicio, hora_fim } = req.query;

  let sql    = 'SELECT * FROM leads WHERE 1=1';
  const params = [];

  if (data_inicio) { sql += ' AND date(data_hora) >= ?'; params.push(data_inicio); }
  if (data_fim)    { sql += ' AND date(data_hora) <= ?'; params.push(data_fim); }
  if (hora_inicio) { sql += " AND strftime('%H:%M', data_hora) >= ?"; params.push(hora_inicio); }
  if (hora_fim)    { sql += " AND strftime('%H:%M', data_hora) <= ?"; params.push(hora_fim); }

  sql += ' ORDER BY id DESC';

  const leads = db.prepare(sql).all(...params);

  // Formata para exibição BR
  const rows = leads.map(l => {
    const d = new Date(l.data_hora);
    return {
      'Nome':              l.nome,
      'E-mail':            l.email,
      'Modelo do Veículo': l.modelo_veiculo,
      'Ano':               l.ano_veiculo,
      'Data':              d.toLocaleDateString('pt-BR'),
      'Hora':              d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);

  // Largura das colunas
  ws['!cols'] = [
    { wch: 28 }, { wch: 32 }, { wch: 22 }, { wch: 8 }, { wch: 14 }, { wch: 10 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Leads');

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const filename = `leads_sattrack_${new Date().toISOString().slice(0,10)}.xlsx`;

  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// ─────────────────────────────────────────────────────────────────────────────
// ROTAS DE CONFIGURAÇÃO (vídeo)
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/config/video — público (usado pela obrigado.html)
app.get('/api/config/video', (req, res) => {
  const row = db.prepare("SELECT valor FROM config WHERE chave = 'video_url'").get();
  res.json({ url: row ? row.valor : '' });
});

// POST /api/config/video — protegido (admin)
app.post('/api/config/video', requireAuth, (req, res) => {
  const { url } = req.body;
  if (!url || !url.trim()) {
    return res.status(400).json({ ok: false, mensagem: 'URL inválida.' });
  }

  const embedUrl = toEmbedUrl(url.trim());

  db.prepare(`
    INSERT OR REPLACE INTO config (chave, valor) VALUES ('video_url', ?)
  `).run(embedUrl);

  res.json({ ok: true, url: embedUrl });
});

// ─────────────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n✅  Sattrack rodando em http://localhost:${PORT}`);
  console.log(`    Admin:  http://localhost:${PORT}/admin/login\n`);
});
