/* TicketDesk — abertura, acompanhamento e atualização de chamados */

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const escapar = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const banco = {
  ler(k, padrao) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? padrao; } catch { return padrao; } },
  salvar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem storage */ } }
};

const STATUS = {
  aberto: { nome: 'Aberto', cor: '#2563eb' },
  andamento: { nome: 'Em andamento', cor: '#d97706' },
  aguardando: { nome: 'Aguardando solicitante', cor: '#7c3aed' },
  resolvido: { nome: 'Resolvido', cor: '#16a34a' },
  fechado: { nome: 'Fechado', cor: '#64748b' }
};
// prazo de solução (SLA) em horas por prioridade
const PRIORIDADES = {
  critica: { nome: 'Crítica', cor: '#dc2626', peso: 4, sla: 4 },
  alta: { nome: 'Alta', cor: '#ea580c', peso: 3, sla: 8 },
  media: { nome: 'Média', cor: '#ca8a04', peso: 2, sla: 24 },
  baixa: { nome: 'Baixa', cor: '#0891b2', peso: 1, sla: 72 }
};
const CATEGORIAS = ['Computador / notebook', 'Impressora', 'Rede e internet', 'E-mail', 'Sistema / software', 'Acesso e senha', 'Telefonia', 'Outros'];
const TECNICO = 'Suporte T.I';
const ATIVOS = ['aberto', 'andamento', 'aguardando'];

const H = 36e5;
function exemplos() {
  const ag = Date.now();
  const t = (n, titulo, desc, solic, setor, cat, prio, status, horas, hist) => ({ id: n, titulo, desc, solic, setor, cat, prio, status, criado: ag - horas * H, atualizado: ag - (hist.length ? hist[hist.length - 1][0] : horas) * H, hist: hist.map(([h, tipo, txt, extra]) => ({ quando: ag - h * H, tipo, txt, ...(extra || {}) })) });
  return {
    prox: 1049,
    tickets: [
      t(1048, 'Impressora do financeiro não imprime', 'A impressora HP do financeiro mostra "papel atolado", mas não tem papel preso. Já desligamos e ligamos de novo.', 'Carla Mendes', 'Financeiro', 'Impressora', 'alta', 'aberto', 1.5, []),
      t(1047, 'Sem acesso ao sistema de vendas', 'Desde hoje cedo aparece "usuário bloqueado" quando tento entrar no sistema de vendas.', 'Rafael Nunes', 'Comercial', 'Acesso e senha', 'critica', 'andamento', 3, [[2.5, 'status', 'andamento'], [2.4, 'comentario', 'Senha resetada. Pode testar e me avisar?', { autor: TECNICO }]]),
      t(1046, 'Notebook muito lento', 'O notebook demora mais de 5 minutos para ligar e trava ao abrir o Excel.', 'Juliana Prado', 'RH', 'Computador / notebook', 'media', 'aguardando', 26, [[24, 'status', 'andamento'], [20, 'comentario', 'Verifiquei remotamente: disco com 98% de uso. Preciso que deixe o notebook comigo amanhã para limpeza e formatação.', { autor: TECNICO }], [20, 'status', 'aguardando']]),
      t(1045, 'Wi-Fi cai na sala de reunião', 'A conexão cai várias vezes durante as videochamadas na sala 2.', 'Marcos Lima', 'Diretoria', 'Rede e internet', 'alta', 'andamento', 30, [[28, 'status', 'andamento'], [27, 'comentario', 'Roteador da sala está no limite de conexões. Vou instalar um repetidor.', { autor: TECNICO, interno: true }]]),
      t(1044, 'Configurar e-mail no celular novo', 'Comprei um celular novo e preciso do e-mail da empresa nele.', 'Bia Souza', 'Marketing', 'E-mail', 'baixa', 'aberto', 40, []),
      t(1043, 'Instalar programa de edição de imagem', 'Preciso do editor de imagens instalado na minha máquina para os posts.', 'Bia Souza', 'Marketing', 'Sistema / software', 'baixa', 'resolvido', 72, [[70, 'status', 'andamento'], [50, 'comentario', 'Instalado e licença ativada.', { autor: TECNICO }], [50, 'status', 'resolvido']]),
      t(1042, 'Ramal 214 sem linha', 'O telefone do ramal 214 está mudo.', 'Carla Mendes', 'Financeiro', 'Telefonia', 'media', 'fechado', 120, [[118, 'status', 'andamento'], [117, 'comentario', 'Cabo de rede do telefone estava solto. Recolocado.', { autor: TECNICO }], [117, 'status', 'resolvido'], [96, 'status', 'fechado']])
    ]
  };
}
let dados = banco.ler('td_dados', null) ?? exemplos();
const salvar = () => banco.salvar('td_dados', dados);
let fila = 'ativos', selecionado = banco.ler('td_sel', null);

/* ---------- Utilitários ---------- */
function quando(t) {
  const m = Math.round((Date.now() - t) / 6e4);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  if (m < 1440) return `há ${Math.round(m / 60)} h`;
  const d = Math.round(m / 1440);
  return d < 30 ? `há ${d} ${d === 1 ? 'dia' : 'dias'}` : new Date(t).toLocaleDateString('pt-BR');
}
const dataHora = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const prazo = (tk) => tk.criado + PRIORIDADES[tk.prio].sla * H;
const atrasado = (tk) => ATIVOS.includes(tk.status) && Date.now() > prazo(tk);
function tempoAte(t) {
  const m = Math.round((t - Date.now()) / 6e4), a = Math.abs(m);
  const txt = a < 60 ? `${a} min` : a < 1440 ? `${Math.round(a / 60)} h` : `${Math.round(a / 1440)} d`;
  return m >= 0 ? `vence em ${txt}` : `atrasado ${txt}`;
}

/* ---------- Filas e filtros ---------- */
const FILAS = [
  ['ativos', 'Em aberto', '#6366f1', (t) => ATIVOS.includes(t.status)],
  ['atrasados', 'Fora do prazo', '#ef4444', atrasado],
  ['todos', 'Todos', '#94a3b8', () => true],
  ...Object.entries(STATUS).map(([id, s]) => [id, s.nome, s.cor, (t) => t.status === id])
];
function filtrados() {
  const f = $('#busca').value.trim().toLowerCase(), p = $('#f-prio').value, c = $('#f-cat').value;
  const teste = FILAS.find((x) => x[0] === fila)[3];
  const lista = dados.tickets.filter((t) => teste(t) && (!p || t.prio === p) && (!c || t.cat === c) &&
    (!f || `#${t.id} ${t.titulo} ${t.solic} ${t.setor}`.toLowerCase().includes(f.replace(/^#/, '#'))));
  const o = $('#ordem').value;
  const ord = { recentes: (a, b) => b.criado - a.criado, antigos: (a, b) => a.criado - b.criado, atualizados: (a, b) => b.atualizado - a.atualizado,
    prioridade: (a, b) => PRIORIDADES[b.prio].peso - PRIORIDADES[a.prio].peso || prazo(a) - prazo(b) }[o];
  return lista.sort(ord);
}

/* ---------- Desenho ---------- */
function desenharFilas() {
  $('#filas').innerHTML = FILAS.map(([id, nome, cor, f], i) => `${i === 3 ? '<h2>Por status</h2>' : ''}<button class="fila" data-fila="${id}" aria-current="${id === fila}" style="--c:${cor}"><i></i>${nome}<span>${dados.tickets.filter(f).length}</span></button>`).join('');
  const resolvidos = dados.tickets.filter((t) => ['resolvido', 'fechado'].includes(t.status));
  const noPrazo = resolvidos.filter((t) => { const r = [...t.hist].reverse().find((h) => h.tipo === 'status' && h.txt === 'resolvido'); return r && r.quando <= prazo(t); });
  const pct = resolvidos.length ? Math.round((noPrazo.length / resolvidos.length) * 100) : 100;
  $('#sla').innerHTML = `Resolvidos no prazo<b>${pct}%</b><div class="barra-sla"><i style="width:${pct}%"></i></div>${resolvidos.length} chamados resolvidos · ${dados.tickets.filter(atrasado).length} fora do prazo agora`;
}
function desenharLista() {
  const lista = filtrados();
  $('#lista').innerHTML = lista.length ? lista.map((t) => {
    const s = STATUS[t.status], p = PRIORIDADES[t.prio];
    return `<li><button class="ticket" data-id="${t.id}" aria-current="${t.id === selecionado}">
      <span class="ticket__topo"><span>#${t.id} · ${escapar(t.solic)}</span><span>${quando(t.criado)}</span></span>
      <b>${escapar(t.titulo)}</b>
      <span class="ticket__rod"><span class="pill" style="--c:${s.cor}">${s.nome}</span><span class="pill" style="--c:${p.cor}">${p.nome}</span>${ATIVOS.includes(t.status) ? `<span class="${atrasado(t) ? 'atraso' : ''}">⏱ ${tempoAte(prazo(t))}</span>` : ''}${t.hist.some((h) => h.tipo === 'comentario') ? `<span>💬 ${t.hist.filter((h) => h.tipo === 'comentario').length}</span>` : ''}</span>
    </button></li>`;
  }).join('') : `<li class="vazio">Nenhum chamado ${fila === 'atrasados' ? 'fora do prazo 🎉' : 'por aqui.'}</li>`;
}
function desenharDetalhe() {
  const t = dados.tickets.find((x) => x.id === selecionado);
  $('.corpo').classList.toggle('com-detalhe', !!t);
  if (!t) { $('#detalhe').innerHTML = '<p class="vazio">Selecione um chamado para ver os detalhes.</p>'; return; }
  const s = STATUS[t.status], p = PRIORIDADES[t.prio];
  const evento = (h) => {
    if (h.tipo === 'comentario') return `<li style="--c:${h.interno ? '#f59e0b' : '#6366f1'}"><div class="com ${h.interno ? 'interno' : ''}"><header><b>${escapar(h.autor)}${h.interno ? ' · nota interna 🔒' : ''}</b><span>${dataHora(h.quando)}</span></header><p>${escapar(h.txt)}</p></div></li>`;
    if (h.tipo === 'status') return `<li style="--c:${STATUS[h.txt].cor}"><span class="ev">Status alterado para <b>${STATUS[h.txt].nome}</b> · ${dataHora(h.quando)}</span></li>`;
    if (h.tipo === 'prio') return `<li><span class="ev">Prioridade alterada para <b>${PRIORIDADES[h.txt].nome}</b> · ${dataHora(h.quando)}</span></li>`;
    return '';
  };
  const ativo = ATIVOS.includes(t.status);
  $('#detalhe').innerHTML = `
    <button class="voltar" id="voltar">‹ Voltar para a lista</button>
    <div class="det__topo"><div><span class="det__num">#${t.id} · aberto ${quando(t.criado)} por ${escapar(t.solic)}${t.setor ? ` (${escapar(t.setor)})` : ''}</span><h2>${escapar(t.titulo)}</h2></div>
      <div class="acoes-det">${ativo ? `<button class="btn" data-status="resolvido">✓ Marcar como resolvido</button>` : t.status === 'resolvido' ? `<button class="btn claro" data-status="andamento">Reabrir</button><button class="btn" data-status="fechado">Fechar chamado</button>` : `<button class="btn claro" data-status="aberto">Reabrir</button>`}</div></div>
    <div class="meta">
      <div><small>Status</small><select id="d-status" style="color:${s.cor}">${Object.entries(STATUS).map(([id, x]) => `<option value="${id}" ${id === t.status ? 'selected' : ''}>${x.nome}</option>`).join('')}</select></div>
      <div><small>Prioridade</small><select id="d-prio" style="color:${p.cor}">${Object.entries(PRIORIDADES).map(([id, x]) => `<option value="${id}" ${id === t.prio ? 'selected' : ''}>${x.nome}</option>`).join('')}</select></div>
      <div><small>Categoria</small><b>${escapar(t.cat)}</b></div>
      <div><small>Prazo (SLA ${p.sla} h)</small><b class="${atrasado(t) ? 'atraso' : ''}">${ativo ? tempoAte(prazo(t)) : dataHora(prazo(t))}</b></div>
    </div>
    <p class="descricao">${escapar(t.desc)}</p>
    <ol class="timeline"><li style="--c:#2563eb"><span class="ev"><b>Chamado aberto</b> · ${dataHora(t.criado)}</span></li>${t.hist.map(evento).join('')}</ol>
    <form class="responder" id="responder">
      <label class="sr" for="r-texto">Atualização</label>
      <textarea id="r-texto" rows="3" maxlength="1500" placeholder="Escreva uma atualização para o solicitante…" required></textarea>
      <div class="responder__rod">
        <label class="check"><input type="checkbox" id="r-interno"> Nota interna (só a equipe vê)</label>
        <span class="acoes-det"><select id="r-status" aria-label="Mudar status junto"><option value="">Manter status</option>${Object.entries(STATUS).filter(([id]) => id !== t.status).map(([id, x]) => `<option value="${id}">→ ${x.nome}</option>`).join('')}</select><button class="btn">Enviar</button></span>
      </div>
    </form>`;
}
function desenhar() { desenharFilas(); desenharLista(); desenharDetalhe(); }

/* ---------- Ações ---------- */
function mudarStatus(t, novo) {
  if (t.status === novo) return;
  t.status = novo; t.atualizado = Date.now();
  t.hist.push({ quando: Date.now(), tipo: 'status', txt: novo });
}
$('#filas').addEventListener('click', (e) => { const b = e.target.closest('[data-fila]'); if (b) { fila = b.dataset.fila; desenharFilas(); desenharLista(); } });
$('#lista').addEventListener('click', (e) => {
  const b = e.target.closest('[data-id]'); if (!b) return;
  selecionado = +b.dataset.id; banco.salvar('td_sel', selecionado);
  desenharLista(); desenharDetalhe(); $('#detalhe').scrollTop = 0;
  if (matchMedia('(max-width: 860px)').matches) scrollTo(0, 0);
});
$('#detalhe').addEventListener('click', (e) => {
  if (e.target.id === 'voltar') { selecionado = null; desenharLista(); desenharDetalhe(); return; }
  const b = e.target.closest('[data-status]'); if (!b) return;
  const t = dados.tickets.find((x) => x.id === selecionado);
  mudarStatus(t, b.dataset.status); salvar(); desenhar();
  toast(`#${t.id} → ${STATUS[t.status].nome}`);
});
$('#detalhe').addEventListener('change', (e) => {
  const t = dados.tickets.find((x) => x.id === selecionado); if (!t) return;
  if (e.target.id === 'd-status') { mudarStatus(t, e.target.value); salvar(); desenhar(); toast(`Status: ${STATUS[t.status].nome}`); }
  if (e.target.id === 'd-prio') { t.prio = e.target.value; t.atualizado = Date.now(); t.hist.push({ quando: Date.now(), tipo: 'prio', txt: t.prio }); salvar(); desenhar(); toast(`Prioridade: ${PRIORIDADES[t.prio].nome}`); }
});
$('#detalhe').addEventListener('submit', (e) => {
  if (e.target.id !== 'responder') return;
  e.preventDefault();
  const t = dados.tickets.find((x) => x.id === selecionado), txt = $('#r-texto').value.trim();
  if (!txt) return;
  t.hist.push({ quando: Date.now(), tipo: 'comentario', txt, autor: TECNICO, interno: $('#r-interno').checked });
  t.atualizado = Date.now();
  const novo = $('#r-status').value;
  if (novo) mudarStatus(t, novo); else if (t.status === 'aberto') mudarStatus(t, 'andamento');
  salvar(); desenhar(); toast('Atualização registrada');
});
['busca', 'f-prio', 'f-cat', 'ordem'].forEach((id) => $('#' + id).addEventListener('input', desenharLista));

/* ---------- Novo chamado ---------- */
$('#f-prio').innerHTML += Object.entries(PRIORIDADES).map(([id, p]) => `<option value="${id}">${p.nome}</option>`).join('');
$('#f-cat').innerHTML += CATEGORIAS.map((c) => `<option>${c}</option>`).join('');
$('#n-cat').innerHTML = CATEGORIAS.map((c) => `<option>${c}</option>`).join('');
$('#n-prio').innerHTML = Object.entries(PRIORIDADES).map(([id, p]) => `<option value="${id}" ${id === 'media' ? 'selected' : ''}>${p.nome} — resolver em até ${p.sla} h</option>`).join('');
const mostrarPrazo = () => { const p = PRIORIDADES[$('#n-prio').value]; $('#n-prazo').textContent = `Prazo de solução: até ${dataHora(Date.now() + p.sla * H)}.`; };
$('#n-prio').addEventListener('change', mostrarPrazo);
$('#novo').addEventListener('click', () => {
  $('#form-novo').reset(); $('#dlg-novo').returnValue = '';
  $('#n-solic').value = banco.ler('td_solic', ''); $('#n-prio').value = 'media';
  $('#setores').innerHTML = [...new Set(dados.tickets.map((t) => t.setor).filter(Boolean))].map((s) => `<option value="${escapar(s)}">`).join('');
  mostrarPrazo(); $('#dlg-novo').showModal(); $('#n-titulo').focus();
});
$('#dlg-novo').addEventListener('close', () => {
  if ($('#dlg-novo').returnValue !== 'salvar') return;
  const t = { id: dados.prox++, titulo: $('#n-titulo').value.trim(), desc: $('#n-desc').value.trim(), solic: $('#n-solic').value.trim(), setor: $('#n-setor').value.trim(), cat: $('#n-cat').value, prio: $('#n-prio').value, status: 'aberto', criado: Date.now(), atualizado: Date.now(), hist: [] };
  dados.tickets.push(t); banco.salvar('td_solic', t.solic);
  selecionado = t.id; fila = 'ativos'; salvar(); desenhar();
  toast(`Chamado #${t.id} aberto`);
});

let timerToast;
function toast(msg) { const t = $('#toast'); (document.querySelector('dialog[open]') || document.body).append(t); t.textContent = msg; t.hidden = false; clearTimeout(timerToast); timerToast = setTimeout(() => { t.hidden = true; }, 2400); }

if (matchMedia('(max-width: 860px)').matches) selecionado = null; // no celular começa pela lista
else if (!dados.tickets.some((t) => t.id === selecionado)) selecionado = filtrados()[0]?.id ?? null;
desenhar();
setInterval(() => { desenharFilas(); desenharLista(); }, 60000); // atualiza prazos a cada minuto
