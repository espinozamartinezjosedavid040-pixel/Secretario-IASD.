if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

const DB_NAME = 'iasd_secretaria_db', DB_STORE = 'libros_files';
function openDB() {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => { if (!e.target.result.objectStoreNames.contains(DB_STORE)) e.target.result.createObjectStore(DB_STORE); };
    req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error);
  });
}
async function idbPutFile(key, obj) { const db = await openDB(); return new Promise((res, rej) => { const tx = db.transaction(DB_STORE,'readwrite'); tx.objectStore(DB_STORE).put(obj, key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }
async function idbGetFile(key) { const db = await openDB(); return new Promise((res, rej) => { const tx = db.transaction(DB_STORE,'readonly'); const r = tx.objectStore(DB_STORE).get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function idbDeleteFile(key) { const db = await openDB(); return new Promise((res, rej) => { const tx = db.transaction(DB_STORE,'readwrite'); tx.objectStore(DB_STORE).delete(key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }

const LS_CURRENT = 'iasd_acta_actual_v1', LS_HISTORY = 'iasd_actas_historial_v1', LS_TEMPLATE = 'iasd_miembros_base_v1', LS_BOOKS = 'iasd_libros_meta_v1', LS_SYNC_CODE = 'iasd_sync_code_v1';
const DEFAULT_BOOKS = [
  { id: 'book_1', nombre: 'Manual de la Iglesia', desc: 'Normas y procedimientos oficiales IASD', url: '', pdfName: '' },
  { id: 'book_2', nombre: 'Libro de Actas', desc: 'Archivo histórico de juntas administrativas', url: '', pdfName: '' },
  { id: 'book_3', nombre: 'Registro de Feligresía', desc: 'Control de miembros y traslados', url: '', pdfName: '' },
  { id: 'book_4', nombre: 'Libro de Bautismos', desc: 'Actas de bautismos y profesión de fe', url: '', pdfName: '' },
  { id: 'book_5', nombre: 'Registro de Matrimonios', desc: 'Actas de ceremonias matrimoniales', url: '', pdfName: '' },
  { id: 'book_6', nombre: 'Libro de Dedicación de Niños', desc: 'Registro de presentaciones infantiles', url: '', pdfName: '' },
  { id: 'book_7', nombre: 'Reglamentos / Estatutos', desc: 'Estatutos locales y políticas de Asociación', url: '', pdfName: '' }
];

function todayISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function nowTimeHHMM() { const d = new Date(); return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; }
function createEmptyState() {
  return {
    id: 'acta_' + Date.now(),
    junta: { iniciada: false, iglesia: 'Iglesia Adventista del Séptimo Día', tipo: 'Ordinaria', fecha: todayISO(), horaInicio: '', horaOracion: '', quienOro: '' },
    asistencia: { lista: [], manualCount: null }, agenda: [],
    tesoreria: { saldoAnterior: '', diezmos: '', ofrendas: '', fondosLocales: '', salidas: '', saldoActualManual: '', editarManual: false, observaciones: '' },
    roles: [], minutas: [], cierre: { horaTermino: '', oracionFinal: '', secretario: '', firmaDataUrl: '' }
  };
}

let state = (() => { try { const r = localStorage.getItem(LS_CURRENT); if (r) return { ...createEmptyState(), ...JSON.parse(r) }; } catch(e){} return createEmptyState(); })();
let libros = (() => { try { const r = localStorage.getItem(LS_BOOKS); if (r) { const p = JSON.parse(r); if (Array.isArray(p) && p.length === 7) return p; } } catch(e){} return JSON.parse(JSON.stringify(DEFAULT_BOOKS)); })();
let currentPdfUrl = null, isApplyingRemote = false;

function saveState(opts = {}) {
  try { localStorage.setItem(LS_CURRENT, JSON.stringify(state)); } catch(e){}
  document.getElementById('pill-saved').textContent = `💾 ${new Date().toLocaleTimeString('es-MX', { hour:'2-digit', minute:'2-digit', second:'2-digit' })}`;
  updateTopCounters();
  if (!opts.skipSync && !isApplyingRemote && typeof scheduleP2PBroadcast === 'function') scheduleP2PBroadcast();
}
function saveLibros(opts = {}) {
  try { localStorage.setItem(LS_BOOKS, JSON.stringify(libros)); } catch(e){}
  if (!opts.skipSync && !isApplyingRemote && typeof scheduleP2PBroadcast === 'function') scheduleP2PBroadcast();
}

function escapeHtml(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function showToast(msg) { const el = document.getElementById('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(window._t); window._t = setTimeout(() => el.classList.remove('show'), 2800); }
function formatMoney(n) { return '$' + (parseFloat(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function formatDateReadable(iso) { if (!iso) return '—'; const [y,m,d] = iso.split('-'); if (!y||!m||!d) return iso; const ms = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']; return `${parseInt(d,10)} de ${ms[parseInt(m,10)-1]||m} de ${y}`; }
function getDayName(iso) { if (!iso) return ''; const [y,m,d] = iso.split('-').map(Number); return ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'][new Date(y,m-1,d).getDay()] || ''; }

function updateTopCounters() {
  const p = getPresentesCount(), ag = state.agenda.filter(a => !a.tratado).length, min = state.minutas.length;
  document.getElementById('pill-presentes').textContent = `Presentes: ${p}`;
  document.getElementById('badge-asistencia').textContent = p; document.getElementById('mbadge-asistencia').textContent = p;
  document.getElementById('badge-agenda').textContent = ag; document.getElementById('mbadge-agenda').textContent = ag;
  document.getElementById('badge-minutas').textContent = min; document.getElementById('mbadge-minutas').textContent = min;
}

function switchSection(secId) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  const t = document.getElementById('sec-' + secId); if (t) t.classList.add('active');
  document.querySelectorAll('.nav-btn[data-sec]').forEach(b => b.classList.toggle('active', b.dataset.sec === secId));
  if (secId === 'cierre') renderActaPreview();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
document.querySelectorAll('.nav-btn[data-sec]').forEach(b => b.addEventListener('click', () => switchSection(b.dataset.sec)));

function renderInicio() {
  document.getElementById('junta-iglesia').value = state.junta.iglesia || '';
  document.getElementById('junta-fecha').value = state.junta.fecha || todayISO();
  document.getElementById('junta-hora-inicio').value = state.junta.horaInicio || '';
  document.getElementById('junta-hora-oracion').value = state.junta.horaOracion || '';
  document.getElementById('junta-quien-oro').value = state.junta.quienOro || '';
  document.getElementById('tipo-ordinaria').classList.toggle('active', state.junta.tipo === 'Ordinaria');
  document.getElementById('tipo-extraordinaria').classList.toggle('active', state.junta.tipo === 'Extraordinaria');
  const btn = document.getElementById('btn-iniciar-junta'), pill = document.getElementById('pill-junta-status');
  if (state.junta.iniciada) { btn.textContent = '✅ Junta en Curso'; btn.className = 'btn btn-gold btn-lg'; pill.textContent = `🟢 ${state.junta.tipo}`; pill.classList.add('active'); }
  else { btn.textContent = '▶️ Iniciar Junta'; btn.className = 'btn btn-success btn-lg'; pill.textContent = '⏳ Sin iniciar'; pill.classList.remove('active'); }
  document.getElementById('topbar-church').textContent = state.junta.iglesia || 'Iglesia Adventista del Séptimo Día';
}
function setTipoJunta(t) { state.junta.tipo = t; renderInicio(); saveState(); }
function iniciarJunta() { state.junta.iniciada = true; if (!state.junta.horaInicio) state.junta.horaInicio = nowTimeHHMM(); if (!state.junta.fecha) state.junta.fecha = todayISO(); renderInicio(); saveState(); showToast('¡Junta iniciada!'); }
function setNowTime(id, prop) { const t = nowTimeHHMM(); document.getElementById(id).value = t; if (prop === 'horaTermino') { state.cierre.horaTermino = t; renderActaPreview(); } else state.junta[prop] = t; saveState(); showToast(`Hora: ${t}`); }
['junta-iglesia','junta-fecha','junta-hora-inicio','junta-hora-oracion','junta-quien-oro'].forEach(id => {
  document.getElementById(id).addEventListener('input', e => {
    const m = { 'junta-iglesia':'iglesia', 'junta-fecha':'fecha', 'junta-hora-inicio':'horaInicio', 'junta-hora-oracion':'horaOracion', 'junta-quien-oro':'quienOro' };
    state.junta[m[id]] = e.target.value;
    if (id === 'junta-iglesia') document.getElementById('topbar-church').textContent = e.target.value || 'Iglesia Adventista del Séptimo Día';
    saveState();
  });
});

function getPresentesCount() { return (state.asistencia.manualCount !== null && state.asistencia.manualCount !== undefined) ? Math.max(0, parseInt(state.asistencia.manualCount, 10) || 0) : state.asistencia.lista.length; }
function toggleCargoLibre() { document.getElementById('wrap-cargo-libre').style.display = document.getElementById('asist-cargo').value === 'OTRO' ? 'flex' : 'none'; }
function addAsistente() {
  const nEl = document.getElementById('asist-nombre'), sel = document.getElementById('asist-cargo').value, lib = document.getElementById('asist-cargo-libre');
  const nombre = nEl.value.trim(), cargo = sel === 'OTRO' ? (lib.value.trim() || 'Miembro') : sel;
  if (!nombre) return showToast('Escribe el nombre');
  state.asistencia.lista.push({ id: 'as_' + Date.now() + Math.random().toString(16).slice(2,6), nombre, cargo });
  nEl.value = ''; lib.value = ''; nEl.focus(); renderAsistencia(); saveState(); showToast('Asistente agregado');
}
function removeAsistente(id) { state.asistencia.lista = state.asistencia.lista.filter(a => a.id !== id); renderAsistencia(); saveState(); }
function adjustPresentes(d) { state.asistencia.manualCount = Math.max(0, getPresentesCount() + d); renderAsistencia(); saveState(); }
document.getElementById('manual-presentes-input').addEventListener('input', e => {
  const v = parseInt(e.target.value, 10); state.asistencia.manualCount = isNaN(v) ? 0 : Math.max(0, v);
  document.getElementById('display-presentes').textContent = getPresentesCount(); document.getElementById('counter-mode-label').textContent = 'Ajuste manual activo'; saveState();
});
function syncPresentesAuto() { state.asistencia.manualCount = null; renderAsistencia(); saveState(); showToast('Contador automático'); }
function guardarPlantillaAsistentes() { if (!state.asistencia.lista.length) return showToast('Agrega miembros primero'); localStorage.setItem(LS_TEMPLATE, JSON.stringify(state.asistencia.lista)); showToast('Lista base guardada'); }
function cargarPlantillaAsistentes() {
  const r = localStorage.getItem(LS_TEMPLATE); if (!r) return showToast('Sin lista base guardada');
  const tpl = JSON.parse(r); state.asistencia.lista = tpl.map((x,i) => ({ id: 'as_'+Date.now()+'_'+i, nombre: x.nombre, cargo: x.cargo }));
  state.asistencia.manualCount = null; renderAsistencia(); saveState(); showToast(`Cargados ${tpl.length} miembros`);
}
function renderAsistencia() {
  const c = getPresentesCount();
  document.getElementById('display-presentes').textContent = c; document.getElementById('manual-presentes-input').value = c;
  document.getElementById('list-count-pill').textContent = `${state.asistencia.lista.length} en lista`;
  document.getElementById('counter-mode-label').textContent = state.asistencia.manualCount === null ? 'Calculado automáticamente' : 'Ajuste manual activo';
  document.getElementById('asistencia-list').innerHTML = state.asistencia.lista.length
    ? state.asistencia.lista.map((a,i) => `<div class="list-row"><div><strong>${i+1}. ${escapeHtml(a.nombre)}</strong><div style="color:var(--muted);font-size:14px;">Cargo: <strong>${escapeHtml(a.cargo)}</strong></div></div><button type="button" class="btn btn-danger btn-sm" onclick="removeAsistente('${a.id}')">🗑️ Quitar</button></div>`).join('')
    : '<div style="color:var(--muted);text-align:center;padding:16px;">Sin asistentes registrados.</div>';
  updateTopCounters(); renderMinutas();
}

function addAgendaItem() {
  const t = document.getElementById('agenda-titulo'), n = document.getElementById('agenda-notas');
  if (!t.value.trim()) return showToast('Escribe el punto');
  state.agenda.push({ id: 'ag_'+Date.now(), titulo: t.value.trim(), notas: n.value.trim(), tratado: false });
  t.value = ''; n.value = ''; renderAgenda(); saveState(); showToast('Punto agregado');
}
function toggleAgendaTratado(id) { const x = state.agenda.find(a => a.id === id); if (x) { x.tratado = !x.tratado; renderAgenda(); saveState(); } }
function removeAgendaItem(id) { state.agenda = state.agenda.filter(a => a.id !== id); renderAgenda(); saveState(); }
function convertirAgendaEnMinuta(id) { const x = state.agenda.find(a => a.id === id); if (!x) return; x.tratado = true; addMinuta({ titulo: x.titulo, descripcion: x.notas || '' }); renderAgenda(); saveState(); switchSection('minutas'); showToast('Convertido en Minuta'); }
function renderAgenda() {
  document.getElementById('agenda-list').innerHTML = state.agenda.length
    ? state.agenda.map((x,i) => `<div class="list-row ${x.tratado?'done':''}"><div style="display:flex;align-items:flex-start;gap:10px;flex:1;min-width:200px;"><input type="checkbox" class="check-big" ${x.tratado?'checked':''} onchange="toggleAgendaTratado('${x.id}')" /><div><strong style="${x.tratado?'text-decoration:line-through;color:var(--success);':''}">${i+1}. ${escapeHtml(x.titulo)}</strong>${x.notas?`<div style="font-size:13px;color:var(--muted);">${escapeHtml(x.notas)}</div>`:''}</div></div><div style="display:flex;gap:8px;"><button type="button" class="btn btn-primary btn-sm" onclick="convertirAgendaEnMinuta('${x.id}')">🗳️ A Minuta</button><button type="button" class="btn btn-danger btn-sm" onclick="removeAgendaItem('${x.id}')">🗑️</button></div></div>`).join('')
    : '<div style="color:var(--muted);text-align:center;padding:16px;">No hay puntos en agenda.</div>';
  updateTopCounters();
}

function calcTesoreria() {
  const ant = parseFloat(state.tesoreria.saldoAnterior)||0, diez = parseFloat(state.tesoreria.diezmos)||0, ofr = parseFloat(state.tesoreria.ofrendas)||0, loc = parseFloat(state.tesoreria.fondosLocales)||0, sal = parseFloat(state.tesoreria.salidas)||0;
  const totalEnt = diez + ofr + loc, calcAct = ant + totalEnt - sal;
  return { ant, diez, ofr, loc, totalEnt, sal, finalAct: state.tesoreria.editarManual ? (parseFloat(state.tesoreria.saldoActualManual)||0) : calcAct };
}
function renderTesoreria() {
  const t = state.tesoreria, c = calcTesoreria();
  document.getElementById('tes-saldo-ant').value = t.saldoAnterior; document.getElementById('tes-diezmos').value = t.diezmos;
  document.getElementById('tes-ofrendas').value = t.ofrendas; document.getElementById('tes-locales').value = t.fondosLocales;
  document.getElementById('tes-salidas').value = t.salidas; document.getElementById('tes-obs').value = t.observaciones;
  document.getElementById('tes-manual-check').checked = !!t.editarManual;
  const act = document.getElementById('tes-saldo-actual'); act.readOnly = !t.editarManual; act.value = t.editarManual ? t.saldoActualManual : c.finalAct.toFixed(2);
  document.getElementById('sum-ant').textContent = formatMoney(c.ant); document.getElementById('sum-ent').textContent = formatMoney(c.totalEnt);
  document.getElementById('sum-sal').textContent = formatMoney(c.sal); document.getElementById('sum-act').textContent = formatMoney(c.finalAct);
}
[['tes-saldo-ant','saldoAnterior'],['tes-diezmos','diezmos'],['tes-ofrendas','ofrendas'],['tes-locales','fondosLocales'],['tes-salidas','salidas'],['tes-saldo-actual','saldoActualManual'],['tes-obs','observaciones']].forEach(([id,p]) => {
  document.getElementById(id).addEventListener('input', e => { state.tesoreria[p] = e.target.value; renderTesoreria(); saveState(); });
});
document.getElementById('tes-manual-check').addEventListener('change', e => { state.tesoreria.editarManual = e.target.checked; if (e.target.checked && !state.tesoreria.saldoActualManual) state.tesoreria.saldoActualManual = calcTesoreria().finalAct.toFixed(2); renderTesoreria(); saveState(); });

function addRolRow() { state.roles.push({ id: 'rol_'+Date.now()+Math.random().toString(16).slice(2,6), fecha: state.junta.fecha||todayISO(), culto: 'Sábado - Culto Divino', predicador: '', anciano: '' }); renderRoles(); saveState(); }
function updateRol(id,p,v) { const r = state.roles.find(x => x.id === id); if (r) { r[p] = v; if (p==='fecha') { const el = document.getElementById('rolday_'+id); if (el) el.textContent = getDayName(v); } saveState(); } }
function removeRol(id) { state.roles = state.roles.filter(r => r.id !== id); renderRoles(); saveState(); }
function renderRoles() {
  document.getElementById('roles-tbody').innerHTML = state.roles.length
    ? state.roles.map(r => `<tr><td><input type="date" value="${escapeHtml(r.fecha)}" onchange="updateRol('${r.id}','fecha',this.value)" /><small id="rolday_${r.id}" style="color:var(--muted);font-weight:700;">${escapeHtml(getDayName(r.fecha))}</small></td><td><input type="text" list="cultos-sugeridos" value="${escapeHtml(r.culto)}" oninput="updateRol('${r.id}','culto',this.value)" /></td><td><input type="text" value="${escapeHtml(r.predicador)}" placeholder="Predicador" oninput="updateRol('${r.id}','predicador',this.value)" /></td><td><input type="text" value="${escapeHtml(r.anciano)}" placeholder="Anciano" oninput="updateRol('${r.id}','anciano',this.value)" /></td><td><button type="button" class="btn btn-danger btn-sm" onclick="removeRol('${r.id}')">🗑️</button></td></tr>`).join('')
    : '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:16px;">Sin fechas asignadas.</td></tr>';
}

function getMesAnioFromJunta() { const p = (state.junta.fecha||todayISO()).split('-'); return p.length>=2 ? `${p[1].padStart(2,'0')}-${p[0]}` : `12-${new Date().getFullYear()}`; }
function getNextMinutaCode() { let m = 0; state.minutas.forEach(x => { const p = parseInt((x.codigo||'').split('/')[0],10); if (!isNaN(p) && p > m) m = p; }); return `${String(m+1).padStart(3,'0')}/${getMesAnioFromJunta()}`; }
function addMinuta(pre = {}) { state.minutas.push({ id: 'min_'+Date.now()+Math.random().toString(16).slice(2,6), codigo: getNextMinutaCode(), titulo: pre.titulo||'', descripcion: pre.descripcion||'', favor: 0, contra: 0, abstenciones: 0 }); renderMinutas(); saveState(); }
function updateMinuta(id,p,v) { const m = state.minutas.find(x => x.id === id); if (!m) return; m[p] = (p==='favor'||p==='contra'||p==='abstenciones') ? Math.max(0, parseInt(v,10)||0) : v; saveState(); }
function adjustVote(id,p,d) { const m = state.minutas.find(x => x.id === id); if (!m) return; m[p] = Math.max(0, (parseInt(m[p],10)||0)+d); renderMinutas(); saveState(); }
function votarUnanimidad(id) { const m = state.minutas.find(x => x.id === id); if (!m) return; m.favor = getPresentesCount(); m.contra = 0; m.abstenciones = 0; renderMinutas(); saveState(); showToast(`Unanimidad (${m.favor})`); }
function removeMinuta(id) { if (!confirm('¿Eliminar minuta?')) return; state.minutas = state.minutas.filter(m => m.id !== id); renderMinutas(); saveState(); }
function syncMinutasMesAnio() { const s = getMesAnioFromJunta(); state.minutas.forEach((m,i) => { m.codigo = `${(m.codigo||'').split('/')[0]||String(i+1).padStart(3,'0')}/${s}`; }); renderMinutas(); saveState(); showToast(`Actualizado a /${s}`); }
function renderMinutas() {
  const pres = getPresentesCount();
  document.getElementById('minutas-list').innerHTML = state.minutas.length
    ? state.minutas.map(m => `<div class="minuta-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;"><div style="display:flex;align-items:center;ga
