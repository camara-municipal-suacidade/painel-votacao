// Utilitários compartilhados por todas as páginas.
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ini = n => String(n || '').split(' ').filter(Boolean).map(p => p[0]).slice(0, 2).join('').toUpperCase();
const LBL = { sim: 'SIM', nao: 'NÃO', abs: 'ABSTENÇÃO', votou: 'Votou' };
const COR = ['#0f6e7a', '#b5543a', '#5b4fa8', '#2f7d4f', '#a23b6b', '#3b6ea8', '#8a6a1f', '#7a3f2a', '#2c5d63', '#6b4a9e', '#9c3d3d', '#3d7a7a'];
const avatar = v => v.foto
  ? `<span class="av"><img src="${esc(v.foto)}" alt=""></span>`
  : `<span class="av" style="background:${COR[(v.id || 0) % COR.length]}">${esc(ini(v.nome))}</span>`;
const fmtT = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

async function api(url, opts = {}) {
  const r = await fetch(url, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || 'Falha na comunicação com o servidor.'), { status: r.status });
  return j;
}

function toast(t, tipo = 'err') {
  let el = $('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast msg'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.className = 'toast msg ' + tipo; el.textContent = t; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, 5000);
}

// Diálogo de confirmação com campo de texto opcional.
function confirmar(texto, { ok = 'Confirmar', campo = null, senha = false } = {}) {
  return new Promise(res => {
    const d = document.createElement('dialog');
    d.innerHTML = `<p></p>${campo ? `<input id="dlgCampo" type="${senha ? 'password' : 'text'}" style="margin-bottom:14px">` : ''}<div class="row"><button class="pri" value="ok"></button><button value="">Cancelar</button></div>`;
    d.querySelector('p').textContent = texto;
    d.querySelector('.pri').textContent = ok;
    if (campo) d.querySelector('input').placeholder = campo;
    d.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const v = campo ? d.querySelector('input').value.trim() : true;
      if (b.value === 'ok' && campo && !v) return;
      d.close(); d.remove(); res(b.value === 'ok' ? v : null);
    });
    d.addEventListener('cancel', () => { d.remove(); res(null); });
    document.body.append(d); d.showModal();
  });
}

// Garante login com um dos papéis indicados; devolve o usuário.
async function exigirLogin(...papeis) {
  const { user } = await api('/api/me');
  if (!user || (papeis.length && !papeis.includes(user.papel))) { location.href = '/?volta=' + encodeURIComponent(location.pathname); throw new Error('sem login'); }
  const q = $('quem');
  if (q) {
    q.innerHTML = `<span></span><button id="btSenha">Trocar senha</button><button id="btSair">Sair</button>`;
    q.firstChild.textContent = user.nome;
    $('btSair').onclick = async () => { await api('/api/logout', { body: {} }); location.href = '/'; };
    $('btSenha').onclick = trocarSenha;
  }
  document.querySelectorAll('[data-papel]').forEach(a => a.hidden = !a.dataset.papel.split(' ').includes(user.papel));
  if (user.trocar_senha) setTimeout(() => { toast('Defina uma senha pessoal antes de continuar.', ''); trocarSenha(); }, 300);
  return user;
}

async function trocarSenha() {
  const atual = await confirmar('Digite sua senha atual', { ok: 'Continuar', campo: 'Senha atual', senha: true }); if (!atual) return;
  const nova = await confirmar('Digite a nova senha (mínimo 8 caracteres)', { ok: 'Salvar', campo: 'Nova senha', senha: true }); if (!nova) return;
  try { await api('/api/senha', { body: { atual, nova } }); toast('Senha alterada.', 'ok'); } catch (e) { toast(e.message); }
}

// Conecta ao servidor em tempo real e chama fn a cada novo estado.
function aoVivo(fn) {
  const s = io({ transports: ['websocket', 'polling'] });
  s.on('estado', fn);
  const marca = ok => {
    let el = $('conn');
    if (!el) { el = document.createElement('div'); el.id = 'conn'; el.className = 'conn'; el.textContent = 'Sem conexão com o servidor. Reconectando…'; document.body.append(el); }
    el.hidden = ok;
  };
  s.on('connect', () => marca(true));
  s.on('disconnect', () => marca(false));
  return s;
}

// Aplica o brasão e o nome da câmara no cabeçalho de todas as páginas.
function aplicarIdentidade(id) {
  const brand = document.querySelector('.brand');
  if (brand) {
    const nome = brand.querySelector('.brand-nome'); if (nome) nome.textContent = id.camara;
    const svg = brand.querySelector('svg'); let img = brand.querySelector('img');
    if (id.brasao) { if (!img) { img = document.createElement('img'); img.alt = ''; brand.prepend(img); } img.src = id.brasao; if (svg) svg.hidden = true; }
    else { if (img) img.remove(); if (svg) svg.hidden = false; }
  }
  document.querySelectorAll('img.brasao').forEach(i => { i.hidden = !id.brasao; if (id.brasao) i.src = id.brasao; });
  const tema = $('tema'); if (tema && id.tema_v && tema.dataset.v !== id.tema_v) { tema.dataset.v = id.tema_v; tema.href = '/api/tema.css?v=' + id.tema_v; }
}
api('/api/identidade').then(aplicarIdentidade).catch(() => {});
