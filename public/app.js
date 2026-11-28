import { crearStore } from './store.js';
import { ajusteIPC } from './ipc.js';

// ---------- utilidades ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (n == null || isNaN(n) ? '—' : (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('es-CL'));
const mill = n => '$' + (n / 1e6).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' M';
const pct = n => (n == null || !isFinite(n) ? '—' : n.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%');
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fecha = s => (s ? new Date(s + 'T12:00:00').toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const num = v => (v === '' || v == null ? null : Number(v));

const CATS = { inmobiliaria: 'Inmobiliaria', acciones: 'Acciones y ETF', remate: 'Remates judiciales' };
const ESTADOS = ['En cartera', 'En venta', 'Vendida', 'En evaluación'];
const EST_COMPRADOR = ['Interesado', 'Negociando', 'Oferta formal', 'Descartado', 'Cerró'];
const TIPOS_DOC = ['Escritura', 'Certificado de dominio vigente', 'Certificado de hipotecas y gravámenes', 'Avalúo fiscal',
  'Contribuciones', 'Plano', 'Permiso de edificación', 'Contrato / promesa', 'Tasación', 'Foto', 'Otro'];
const TIPOS_TITULAR = { persona: 'Persona natural', empresa: 'Empresa', sociedad: 'Sociedad' };
const TABS = [['resumen', 'Resumen'], ['inmobiliaria', 'Inmobiliaria'], ['acciones', 'Acciones y ETF'],
  ['remate', 'Remates judiciales'], ['titulares', 'Titulares y sociedades'], ['ipc', 'Inflación (IPC)']];

let store, D;
const ui = { tab: 'resumen', titular: '', tipo: '', estado: '', ipcFuturo: 3.0 };

// ---------- cálculos ----------
const titular = id => D.titulares.find(t => t.id === id);
const partsDe = a => D.participaciones.filter(p => p.activo_id === a.id);
const compradoresDe = a => D.compradores.filter(c => c.activo_id === a.id);
const documentosDe = a => (D.documentos || []).filter(d => d.activo_id === a.id).sort((x, y) => (x.created_at < y.created_at ? 1 : -1));
const kb = n => (n == null ? '' : n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1).replace('.', ',') + ' MB');
const selTipoDoc = name => `<select name="${name}">${TIPOS_DOC.map(t => `<option>${t}</option>`).join('')}</select>`;
const listaDocs = a => {
  const docs = documentosDe(a);
  return docs.length ? docs.map(d => `<div class="line"><span><b>${esc(d.nombre)}</b><br><small>${esc(d.tipo_doc)} · ${kb(d.tamano)} · ${fecha(String(d.created_at || '').slice(0, 10))}</small></span>
    <span class="num"><button type="button" class="sm" data-act="abrirDoc" data-id="${d.id}">Abrir</button> <button type="button" class="sm ghost danger" data-act="borrarDoc" data-id="${d.id}">✕</button></span></div>`).join('')
    : '<p class="muted">Sin documentos adjuntos.</p>';
};
const anios = (a, b) => (new Date(b) - new Date(a)) / (365.25 * 86400000);
// Fracción del activo que corresponde al titular filtrado (1 si no hay filtro).
const share = a => (ui.titular ? (partsDe(a).find(p => p.titular_id === ui.titular)?.porcentaje || 0) / 100 : 1);
const vendida = a => a.estado === 'Vendida';
// Valor estimado: si hay plusvalía anual (%), se capitaliza el valor de compra por los años transcurridos.
const tienePv = a => a.plusvalia_anual != null && a.plusvalia_anual !== '';
// Proyección año a año: cada año calendario suma el IPC de ese año y además la plusvalía anual fijada,
// proporcional a los días tenidos ese año.  estimado = compra × Π (1+IPC_año)^f × (1+plusvalía)^f
function proyeccion(a, hastaISO) {
  const compra = num(a.valor_compra) || 0, pv = tienePv(a) ? Number(a.plusvalia_anual) : 0;
  const r = ajusteIPC(compra, a.fecha_compra, hastaISO, D.ipc_anual, ui.ipcFuturo);
  let est = 1;
  const tramos = r.tramos.map(t => {
    const f = t.dias / t.diasAnio, fPv = Math.pow(1 + pv / 100, f);
    const antes = compra * est;
    est *= t.factor * fPv;
    return { ...t, pv, fPv, minimo: compra * t.acumulado, valorEst: compra * est, agregado: compra * est - antes,
      porIPC: antes * (t.factor - 1), porPv: antes * t.factor * (fPv - 1) };
  });
  return { tramos, minimo: r.minimo, estimado: compra * est, ipcEstimado: r.estimado };
}
const estimadoA = (a, fechaISO) => proyeccion(a, fechaISO).estimado;
const estimadoHoy = a => (tienePv(a) ? estimadoA(a, hoyISO()) : num(a.valor_estimado) ?? num(a.valor_compra));
const valorActual = a => (vendida(a) ? num(a.valor_venta) ?? estimadoHoy(a) : estimadoHoy(a));
const valorPlan = a => (!vendida(a) && tienePv(a) && a.fecha_venta_planificada ? estimadoA(a, a.fecha_venta_planificada) : null);

function ipcDe(a) {
  const hasta = vendida(a) && a.fecha_venta_real ? a.fecha_venta_real : hoyISO();
  const hoy = ajusteIPC(num(a.valor_compra), a.fecha_compra, hasta, D.ipc_anual, ui.ipcFuturo);
  const plan = a.fecha_venta_planificada && a.fecha_venta_planificada > hasta && !vendida(a)
    ? ajusteIPC(num(a.valor_compra), a.fecha_compra, a.fecha_venta_planificada, D.ipc_anual, ui.ipcFuturo) : null;
  return { hoy, plan };
}
function anual(a) {
  const fin = vendida(a) && a.fecha_venta_real ? a.fecha_venta_real : hoyISO();
  const y = anios(a.fecha_compra, fin), v = valorActual(a), c = num(a.valor_compra);
  return y >= 0.25 && c > 0 && v > 0 ? (Math.pow(v / c, 1 / y) - 1) * 100 : null;
}

// Rentabilidad de una cartera: acumulada = Σ estimado / Σ compra − 1;
// promedio anual = promedio de la rentabilidad anual compuesta de cada activo, ponderado por su valor de compra.
function rentCartera(list) {
  let c = 0, v = 0, m = 0, wa = 0, wi = 0, w = 0;
  for (const a of list) {
    const sh = share(a), ci = (num(a.valor_compra) || 0) * sh, mi = ipcDe(a).hoy.minimo * sh;
    c += ci; v += (valorActual(a) || 0) * sh; m += mi;
    const an = anual(a);
    const y = anios(a.fecha_compra, vendida(a) && a.fecha_venta_real ? a.fecha_venta_real : hoyISO());
    if (an != null && ci > 0) { wa += an * ci; wi += (Math.pow(mi / ci, 1 / y) - 1) * 100 * ci; w += ci; }
  }
  const anual_ = w ? wa / w : null, ipcAnual = w ? wi / w : null;
  return { compra: c, valor: v, minimo: m, acumulada: c ? (v / c - 1) * 100 : null, ipcAcum: c ? (m / c - 1) * 100 : null,
    anual: anual_, ipcAnual, realAnual: anual_ != null ? ((1 + anual_ / 100) / (1 + ipcAnual / 100) - 1) * 100 : null };
}
const signo = n => (n == null ? '—' : (n >= 0 ? '+' : '') + pct(n));
// Promedio anual total (nominal) = IPC promedio anual compuesto con la rentabilidad real sobre IPC.
const cardsRent = (list, etiqueta) => {
  const r = rentCartera(list);
  return card('Rentabilidad acumulada', signo(r.acumulada), `${etiqueta} · de eso IPC ${signo(r.ipcAcum)} · ${money(r.valor - r.compra)} sobre lo invertido`, r.acumulada >= 0 ? 'green' : 'red') +
    card('Rentabilidad promedio anual', signo(r.anual), `Ya incluye el IPC: inflación ${signo(r.ipcAnual)} y real ${signo(r.realAnual)} por año, compuestos`, r.anual >= 0 ? 'green' : 'red') +
    card('IPC promedio anual', signo(r.ipcAnual), 'Inflación promedio por año desde cada compra', 'gold') +
    card('Rentabilidad real anual', signo(r.realAnual), 'Lo que ganas por año sobre la inflación', r.realAnual >= 0 ? 'green' : 'red');
};

function visibles(cat) {
  return D.activos.filter(a => (!cat || a.categoria === cat) && share(a) > 0)
    .filter(a => !ui.tipo || a.tipo_terreno === ui.tipo)
    .filter(a => !ui.estado || a.estado === ui.estado)
    .sort((x, y) => (x.fecha_compra < y.fecha_compra ? -1 : 1));
}

// ---------- render ----------
function render() {
  const nav = `<nav>${TABS.map(([k, l]) => `<button data-act="tab" data-k="${k}" class="${ui.tab === k ? 'active' : ''}">${l}</button>`).join('')}</nav>`;
  const filtroTit = `<select data-act="filtro" data-k="titular"><option value="">Todos los titulares</option>${D.titulares
    .map(t => `<option value="${t.id}" ${ui.titular === t.id ? 'selected' : ''}>${esc(t.nombre)} · ${TIPOS_TITULAR[t.tipo]}</option>`).join('')}</select>`;
  let body = '';
  if (ui.tab === 'resumen') body = vResumen(filtroTit);
  else if (CATS[ui.tab]) body = vCategoria(ui.tab, filtroTit);
  else if (ui.tab === 'titulares') body = vTitulares();
  else body = vIPC();
  $('#app').innerHTML = nav + body;
}

const card = (l, v, sub = '', cls = '') => `<div class="card"><small>${l}</small><strong class="${cls}">${v}</strong>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;

// Resultado de una venta cerrada: precio de cierre vs compra y vs mínimo IPC a la fecha de venta.
function resultadoVenta(a) {
  const venta = num(a.valor_venta) || 0, compra = num(a.valor_compra) || 0, minimo = ipcDe(a).hoy.minimo;
  return { venta, compra, minimo, util: venta - compra, real: venta - minimo, anual: anual(a) };
}

function vResumen(filtroTit) {
  const all = visibles(), vig = all.filter(a => !vendida(a) && a.categoria !== 'remate');
  const s = (arr, f) => arr.reduce((t, a) => t + (f(a) || 0) * share(a), 0);
  const valor = s(vig, valorActual), costo = s(vig, a => num(a.valor_compra));
  const minimo = s(vig, a => ipcDe(a).hoy.minimo);
  const inmo = s(vig.filter(a => a.categoria === 'inmobiliaria'), valorActual);
  const bajoMin = vig.filter(a => a.categoria === 'inmobiliaria' && valorActual(a) < ipcDe(a).hoy.minimo);
  const proximas = all.filter(a => !vendida(a) && a.fecha_venta_planificada).sort((x, y) => (x.fecha_venta_planificada < y.fecha_venta_planificada ? -1 : 1)).slice(0, 6);
  const vendidas = all.filter(vendida).sort((x, y) => (x.fecha_venta_real < y.fecha_venta_real ? 1 : -1));
  const caja = s(vendidas, a => num(a.valor_venta));
  const total = valor + caja;
  return `<div class="toolbar"><div class="left">${filtroTit}</div></div>
  <div class="grid">
    ${card('Patrimonio total', money(total), 'Activos vigentes + caja')}
    ${card('Activos vigentes', money(valor), 'Valor estimado actual')}
    ${cardsRent(vig, 'Cartera vigente')}
    ${card('Caja disponible', money(caja), vendidas.length ? `De ${vendidas.length} venta(s) cerrada(s)` : 'Aún no hay ventas cerradas', 'green')}
    ${card('Capital invertido', money(costo), 'Valor de compra de lo que sigue en cartera')}
    ${card('Mínimo ajustado por IPC', money(minimo), 'Lo que hay que recuperar hoy para no perder contra la inflación', 'gold')}
    ${card('Utilidad real (sobre IPC)', money(valor - minimo), costo ? `Nominal: ${money(valor - costo)} (${pct((valor / costo - 1) * 100)})` : '', valor >= minimo ? 'green' : 'red')}
    ${card('Bajo el mínimo IPC', String(bajoMin.length), bajoMin.length ? esc(bajoMin.map(a => a.nombre).join(', ')) : 'Ninguna propiedad', bajoMin.length ? 'red' : 'green')}
  </div>
  <section><h3>Distribución del patrimonio</h3>
    <div class="bar"><div style="background:var(--gold);width:${total ? (inmo / total) * 100 : 0}%"></div><div style="background:var(--blue);width:${total ? ((valor - inmo) / total) * 100 : 0}%"></div><div style="background:var(--green);flex:1"></div></div>
    <div class="line"><span><span class="gold">■</span> Inmobiliaria</span><b>${money(inmo)}</b></div>
    <div class="line"><span><span style="color:var(--blue)">■</span> Acciones y ETF</span><b>${money(valor - inmo)}</b></div>
    <div class="line"><span><span class="green">■</span> Caja (ventas cerradas)</span><b>${money(caja)}</b></div>
  </section>
  <section><h3>Ventas cerradas · caja</h3>
    ${vendidas.length ? vendidas.map(a => {
      const r = resultadoVenta(a), sh = share(a);
      return `<div class="line click" data-act="ver" data-id="${a.id}" style="cursor:pointer"><span><b>${esc(a.nombre)}</b><br>
        <small>Vendida el ${fecha(a.fecha_venta_real)} · comprada en ${money(r.compra * sh)} el ${fecha(a.fecha_compra)}</small><br>
        <small class="${r.util >= 0 ? 'green' : 'red'}">Utilidad ${money(r.util * sh)}${r.compra ? ` (${pct((r.venta / r.compra - 1) * 100)})` : ''}</small>
        <small class="${r.real >= 0 ? 'green' : 'red'}"> · ${r.real >= 0 ? 'sobre' : 'bajo'} el mínimo IPC por ${money(Math.abs(r.real) * sh)}</small></span>
        <span class="num">Caja<br><b class="green">${money(r.venta * sh)}</b></span></div>`;
    }).join('') + `<div class="line"><b>Total caja disponible</b><b class="green">${money(caja)}</b></div>` : '<p class="muted">Cuando marques un activo como "Vendida" con su valor de cierre, aparece aquí y suma a la caja.</p>'}
  </section>
  <section><h3>Próximas ventas planificadas</h3>
    ${proximas.length ? proximas.map(a => {
      const { plan, hoy } = ipcDe(a);
      return `<div class="line click" data-act="ver" data-id="${a.id}" style="cursor:pointer"><span>${esc(a.nombre)}<br><small>${fecha(a.fecha_venta_planificada)} · ${compradoresDe(a).filter(c => !['Descartado'].includes(c.estado)).length} posible(s) comprador(es)</small></span>
      <span class="num">Mínimo a esa fecha<br><b class="gold">${money((plan || hoy).minimo * share(a))}</b></span></div>`;
    }).join('') : '<p class="muted">No hay fechas de venta planificadas.</p>'}
  </section>`;
}

function vCategoria(cat, filtroTit) {
  const arr = visibles(cat), activos = arr.filter(a => !vendida(a)), vendidos = arr.filter(vendida)
    .sort((x, y) => (x.fecha_venta_real < y.fecha_venta_real ? 1 : -1));
  const inmo = cat !== 'acciones';
  const filtros = `${filtroTit}
    ${inmo ? `<select data-act="filtro" data-k="tipo"><option value="">Eriazo y con construcción</option>
      <option value="eriazo" ${ui.tipo === 'eriazo' ? 'selected' : ''}>Solo eriazos</option>
      <option value="construccion" ${ui.tipo === 'construccion' ? 'selected' : ''}>Solo con construcción</option></select>` : ''}
    <select data-act="filtro" data-k="estado"><option value="">Todos los estados</option>${ESTADOS.map(e => `<option ${ui.estado === e ? 'selected' : ''}>${e}</option>`).join('')}</select>`;
  const s = (list, f) => list.reduce((t, a) => t + (f(a) || 0) * share(a), 0);
  const celdaActivo = a => `<td><b>${esc(a.nombre)}</b>${a.ticker ? ` <small>${esc(a.ticker)}</small>` : ''}<br>
        ${a.tipo_terreno ? `<span class="tag ${a.tipo_terreno}">${a.tipo_terreno === 'eriazo' ? 'Eriazo' : 'Con construcción'}</span>` : ''}
        ${a.comuna ? `<small>${esc(a.comuna)}</small>` : ''}</td>`;
  const celdaTit = a => `<td>${partsDe(a).map(p => `<span class="tag">${esc(titular(p.titular_id)?.nombre || '?')} ${pct(+p.porcentaje)}</span>`).join('') || '<span class="tag warn">Sin titular</span>'}</td>`;
  // Rentabilidad acumulada: valor estimado vs valor de compra (total desde la compra), y lo que queda sobre el IPC.
  const celdaRent = (a, v, minimo, sh) => {
    const c = num(a.valor_compra);
    if (!c) return '<td class="num">—</td>';
    const r = (v / c - 1) * 100, vp = valorPlan(a);
    return `<td class="num"><b class="${r >= 0 ? 'green' : 'red'}">${r >= 0 ? '+' : ''}${pct(r)}</b><br><small>${r >= 0 ? '+' : '-'}${money(Math.abs(v - c) * sh)}</small>
      ${anual(a) != null ? `<br><small>${signo(anual(a))} por año</small>` : ''}
      <br><small class="${v >= minimo ? 'green' : 'red'}">real s/IPC ${v >= minimo ? '+' : '-'}${money(Math.abs(v - minimo) * sh)}</small>
      ${vp ? `<br><small>a la venta: ${vp >= c ? '+' : ''}${pct((vp / c - 1) * 100)}</small>` : ''}</td>`;
  };
  const rows = activos.map(a => {
    const { hoy, plan } = ipcDe(a), sh = share(a), v = valorActual(a);
    const bajo = v < hoy.minimo;
    const comps = compradoresDe(a).filter(c => c.estado !== 'Descartado');
    return `<tr class="click" data-act="ver" data-id="${a.id}">${celdaActivo(a)}${celdaTit(a)}
      <td>${esc(a.estado)}${comps.length ? `<br><small>${comps.length} comprador(es)</small>` : ''}</td>
      <td class="num">${fecha(a.fecha_compra)}<br>${money(a.valor_compra * sh)}</td>
      <td class="num"><b class="gold">${money(hoy.minimo * sh)}</b><br><small>+${pct((hoy.factor - 1) * 100)} IPC${hoy.estimado ? '*' : ''}</small></td>
      <td class="num ${bajo ? 'red' : ''}">${money(v * sh)}<br><small>${tienePv(a) ? 'IPC + ' + pct(+a.plusvalia_anual) + ' anual' : anual(a) != null ? pct(anual(a)) + ' anual' : ''}</small></td>
      <td class="num">${fecha(a.fecha_venta_planificada)}${valorPlan(a) ? `<br><small>est. ${money(valorPlan(a) * sh)}</small>` : ''}${plan ? `<br><small>mín. ${money(plan.minimo * sh)}</small>` : ''}</td>
      ${celdaRent(a, v, hoy.minimo, sh)}
    </tr>`;
  }).join('');
  const rowsV = vendidos.map(a => {
    const r = resultadoVenta(a), sh = share(a);
    return `<tr class="click" data-act="ver" data-id="${a.id}">${celdaActivo(a)}${celdaTit(a)}
      <td class="num">${fecha(a.fecha_compra)}<br>${money(r.compra * sh)}</td>
      <td class="num">${fecha(a.fecha_venta_real)}<br><b class="green">${money(r.venta * sh)}</b></td>
      <td class="num"><span class="gold">${money(r.minimo * sh)}</span><br><small class="${r.real >= 0 ? 'green' : 'red'}">${r.real >= 0 ? '+' : '-'}${money(Math.abs(r.real) * sh)} vs IPC</small></td>
      <td class="num ${r.util >= 0 ? 'green' : 'red'}">${money(r.util * sh)}<br><small>${r.compra ? pct((r.venta / r.compra - 1) * 100) : ''}${r.anual != null ? ' · ' + pct(r.anual) + ' anual' : ''}</small></td>
    </tr>`;
  }).join('');
  return `<div class="toolbar"><div class="left">${filtros}</div><button class="primary" data-act="nuevo" data-k="${cat}">+ Nuevo</button></div>
  <div class="grid">
    ${card('Costo de adquisición', money(s(activos, a => num(a.valor_compra))), 'De lo que sigue en cartera')}
    ${card('Mínimo ajustado por IPC', money(s(activos, a => ipcDe(a).hoy.minimo)), 'A hoy', 'gold')}
    ${card('Valor estimado', money(s(activos, valorActual)))}
    ${cardsRent(activos, 'Activos en cartera')}
    ${card('Activos en cartera', String(activos.length), inmo ? `${activos.filter(a => a.tipo_terreno === 'eriazo').length} eriazo(s) · ${activos.filter(a => a.tipo_terreno === 'construccion').length} con construcción` : '')}
    ${card('Vendidos · caja', money(s(vendidos, a => num(a.valor_venta))), `${vendidos.length} venta(s) cerrada(s)`, 'green')}
  </div>
  <section class="scroll"><h3>Activos</h3><table>
    <tr><th>Activo</th><th>Titulares</th><th>Estado</th><th class="num">Compra</th><th class="num">Mínimo IPC hoy</th><th class="num">Valor estimado</th><th class="num">Venta planificada</th><th class="num">Rentabilidad<br>acumulada</th></tr>
    ${rows || '<tr><td colspan="8" class="muted">Sin activos en cartera con estos filtros.</td></tr>'}
  </table>
  <p class="note">* Incluye años con IPC estimado. Valores en rojo están bajo el mínimo ajustado por IPC. ${ui.titular ? 'Montos según la participación del titular filtrado.' : ''}</p>
  ${cat === 'remate' ? '<p class="note">Para remates, "fecha de compra" es la fecha de adjudicación o del remate. Gastos y postura máxima: pendiente.</p>' : ''}
  </section>
  <section class="scroll"><h3>Vendidos</h3><table>
    <tr><th>Activo</th><th>Titulares</th><th class="num">Compra</th><th class="num">Venta (cierre)</th><th class="num">Mínimo IPC a la venta</th><th class="num">Utilidad</th></tr>
    ${rowsV || '<tr><td colspan="6" class="muted">Aún no hay ventas cerradas. Cuando marques uno como "Vendida", se mueve aquí.</td></tr>'}
  </table></section>`;
}

function vTitulares() {
  const rows = D.titulares.map(t => {
    const ps = D.participaciones.filter(p => p.titular_id === t.id);
    const val = ps.reduce((s, p) => { const a = D.activos.find(x => x.id === p.activo_id); return a && !vendida(a) ? s + valorActual(a) * p.porcentaje / 100 : s; }, 0);
    return `<tr><td><b>${esc(t.nombre)}</b>${t.rut ? `<br><small>RUT ${esc(t.rut)}</small>` : ''}</td><td>${TIPOS_TITULAR[t.tipo]}</td>
      <td class="num">${ps.length}</td><td class="num">${money(val)}</td><td>${esc(t.notas || '')}</td>
      <td class="num"><button class="sm" data-act="editTit" data-id="${t.id}">Editar</button></td></tr>`;
  }).join('');
  return `<div class="toolbar"><small>Personas, empresas y sociedades que figuran como dueñas de los activos.</small><button class="primary" data-act="editTit">+ Nuevo titular</button></div>
  <section class="scroll"><table><tr><th>Nombre</th><th>Tipo</th><th class="num">Activos</th><th class="num">Valor vigente (su parte)</th><th>Notas</th><th></th></tr>
  ${rows || '<tr><td colspan="6" class="muted">Aún no hay titulares.</td></tr>'}</table></section>`;
}

function vIPC() {
  const filas = [...D.ipc_anual].sort((a, b) => b.anio - a.anio);
  return `<section><h2>Calculadora</h2>
    <form id="calc" class="row">
      <label>Valor de compra (CLP)<input name="v" type="number" min="0" value="100000000"></label>
      <label>Fecha de compra<input name="d" type="date" value="2020-01-01"></label>
      <label>Hasta<input name="h" type="date" value="${hoyISO()}"></label>
    </form><div id="calcOut"></div></section>
  <section><h2>IPC anual de Chile</h2>
    <p class="note">Variación de 12 meses a diciembre de cada año (INE). Se aplica proporcional a los días del año en que se tuvo el activo.
    Los años marcados como estimados (o los que falten) usan la tasa futura de abajo. Puedes corregir cualquier valor.</p>
    <label style="max-width:260px">IPC supuesto para años futuros (%)<input type="number" step="0.1" value="${ui.ipcFuturo}" data-act="ipcFuturo"></label>
    <div class="scroll"><table><tr><th>Año</th><th class="num">IPC %</th><th>Estimado</th><th>Fuente</th></tr>
    ${filas.map(r => `<tr><td>${r.anio}</td><td class="num"><input class="ipc" type="number" step="0.1" value="${r.variacion}" data-act="ipcEdit" data-anio="${r.anio}"></td>
      <td><input type="checkbox" ${r.estimado ? 'checked' : ''} data-act="ipcEst" data-anio="${r.anio}"></td><td><small>${esc(r.fuente || '')}</small></td></tr>`).join('')}
    </table></div>
    <div class="actions"><button data-act="ipcAdd">+ Agregar año</button></div>
  </section>`;
}

function calc() {
  const f = $('#calc'); if (!f) return;
  const v = +f.v.value, r = ajusteIPC(v, f.d.value, f.h.value, D.ipc_anual, ui.ipcFuturo);
  $('#calcOut').innerHTML = `<div class="grid">${card('Valor mínimo', money(r.minimo), '', 'gold')}${card('IPC acumulado', pct((r.factor - 1) * 100), r.estimado ? 'Incluye años estimados' : '')}</div>` + tablaTramos(r, v);
}
function tablaProyeccion(a) {
  const hasta = vendida(a) && a.fecha_venta_real ? a.fecha_venta_real
    : a.fecha_venta_planificada && a.fecha_venta_planificada > hoyISO() ? a.fecha_venta_planificada : hoyISO();
  const pr = proyeccion(a, hasta), hoy = hoyISO();
  if (!pr.tramos.length) return '<p class="muted">Sin período para calcular.</p>';
  const usaPv = tienePv(a);
  return `<p class="note" style="margin-top:0">Cada año suma el IPC de ese año${usaPv ? ` y además ${pct(+a.plusvalia_anual)} de plusvalía` : ''}, proporcional a los días del año en que se tuvo la propiedad.${hasta > hoy ? ' Los años después de hoy son proyección.' : ''}${!usaPv && a.valor_estimado ? ' Esta propiedad usa un valor estimado fijo; fija un % para que el valor estimado siga este cálculo.' : ''}</p>
  <div class="scroll"><table><tr><th>Año</th><th class="num">IPC</th>${usaPv ? '<th class="num">Plusv.</th>' : ''}<th class="num">Mínimo<br>(solo IPC)</th>${usaPv ? '<th class="num">Suma del año</th><th class="num">Valor estimado</th>' : ''}</tr>
  <tr><td>Compra<br><small>${fecha(a.fecha_compra)}</small></td><td></td>${usaPv ? '<td></td>' : ''}<td class="num">${money(a.valor_compra)}</td>${usaPv ? `<td></td><td class="num">${money(a.valor_compra)}</td>` : ''}</tr>
  ${pr.tramos.map(t => `<tr><td>${t.anio}${t.estimado ? '*' : ''}${t.dias < t.diasAnio ? `<br><small>${t.dias} días</small>` : ''}</td><td class="num">${pct(t.tasa)}</td>${usaPv ? `<td class="num">${pct(t.pv)}</td>` : ''}
    <td class="num gold">${money(t.minimo)}</td>${usaPv ? `<td class="num">+${money(t.agregado)}<br><small>IPC ${mill(t.porIPC)} + plusv. ${mill(t.porPv)}</small></td><td class="num green"><b>${money(t.valorEst)}</b></td>` : ''}</tr>`).join('')}
  </table></div>`;
}
const tablaTramos = (r, v) => r.tramos.length ? `<div class="scroll"><table><tr><th>Año</th><th class="num">Días</th><th class="num">IPC año</th><th class="num">Factor tramo</th><th class="num">Valor acumulado</th></tr>
  ${r.tramos.map(t => `<tr><td>${t.anio}${t.estimado ? '*' : ''}</td><td class="num">${t.dias}/${t.diasAnio}</td><td class="num">${pct(t.tasa)}</td><td class="num">${((t.factor - 1) * 100).toFixed(2)}%</td><td class="num">${money(v * t.acumulado)}</td></tr>`).join('')}
  </table></div>` : '<p class="muted">Sin período para ajustar.</p>';

// ---------- diálogos ----------
const dlg = $('#dlg');
function abrir(html) { dlg.innerHTML = html; dlg.showModal(); }

function verActivo(id) {
  const a = D.activos.find(x => x.id === id); if (!a) return;
  const { hoy, plan } = ipcDe(a), v = valorActual(a);
  const comps = compradoresDe(a);
  abrir(`<h2>${esc(a.nombre)}</h2>
    <small>${CATS[a.categoria]} · ${esc(a.estado)}${a.tipo_terreno ? ' · ' + (a.tipo_terreno === 'eriazo' ? 'Eriazo' : 'Con construcción') : ''}</small>
    <div class="grid" style="margin-top:14px">
      ${card('Compra', money(a.valor_compra), fecha(a.fecha_compra))}
      ${card('Mínimo IPC ' + (vendida(a) ? 'a la venta' : 'hoy'), money(hoy.minimo), '+' + pct((hoy.factor - 1) * 100), 'gold')}
      ${plan ? card('Mínimo a venta planificada', money(plan.minimo), fecha(a.fecha_venta_planificada) + (plan.estimado ? ' · usa IPC estimado' : ''), 'gold') : ''}
      ${!vendida(a) && num(a.valor_compra) ? card('Rentabilidad acumulada', `${v >= a.valor_compra ? '+' : ''}${pct((v / a.valor_compra - 1) * 100)}`, `${money(v - a.valor_compra)} sobre la compra · real sobre IPC ${money(v - hoy.minimo)}`, v >= a.valor_compra ? 'green' : 'red') : ''}
      ${card(vendida(a) ? 'Valor de venta' : 'Valor estimado hoy', money(v), tienePv(a) && !vendida(a) ? `IPC de cada año + ${pct(+a.plusvalia_anual)} de plusvalía anual` : anual(a) != null ? pct(anual(a)) + ' anual nominal' : '', v >= hoy.minimo ? 'green' : 'red')}
      ${valorPlan(a) ? card('Valor estimado a venta planificada', money(valorPlan(a)), fecha(a.fecha_venta_planificada) + (plan ? ` · ${valorPlan(a) >= plan.minimo ? 'sobre' : 'bajo'} el mínimo IPC` : ''), plan && valorPlan(a) < plan.minimo ? 'red' : 'green') : ''}
    </div>
    <section><h3>Datos</h3>
      ${[['Dirección', a.direccion], ['Comuna', a.comuna], ['Rol SII', a.rol_sii], ['Terreno', a.m2_terreno && a.m2_terreno + ' m²'], ['Construido', a.m2_construidos && a.m2_construidos + ' m²'],
        ['Ticker', a.ticker], ['Cantidad', a.cantidad], ['Venta planificada', a.fecha_venta_planificada && fecha(a.fecha_venta_planificada)],
        ['Venta real', a.fecha_venta_real && fecha(a.fecha_venta_real)], ['Notas', a.notas]].filter(([, x]) => x).map(([k, x]) => `<div class="line"><span class="muted">${k}</span><span>${esc(x)}</span></div>`).join('')}
      <div class="line"><span class="muted">Titulares</span><span>${partsDe(a).map(p => `${esc(titular(p.titular_id)?.nombre)} ${pct(+p.porcentaje)}`).join(' · ') || '—'}</span></div>
    </section>
    <section><div class="toolbar"><h3 style="margin:0">Posibles compradores</h3><button class="sm" data-act="editComp" data-activo="${a.id}">+ Agregar</button></div>
      ${comps.length ? comps.map(c => `<div class="line"><span><b>${esc(c.nombre)}</b> <span class="tag ${c.estado === 'Descartado' ? 'warn' : c.estado === 'Cerró' ? 'ok' : ''}">${esc(c.estado)}</span><br>
        <small>${esc(c.contacto || '')} ${c.fecha ? '· ' + fecha(c.fecha) : ''} ${c.notas ? '· ' + esc(c.notas) : ''}</small></span>
        <span class="num">${c.oferta ? money(c.oferta) + `<br><small class="${c.oferta >= hoy.minimo ? 'green' : 'red'}">${c.oferta >= hoy.minimo ? 'Sobre' : 'Bajo'} el mínimo IPC</small>` : ''}
        <br><button class="sm ghost" data-act="editComp" data-id="${c.id}">Editar</button></span></div>`).join('') : '<p class="muted">Sin compradores registrados.</p>'}
    </section>
    <section><h3>Documentos</h3><div id="docsLista">${listaDocs(a)}</div>
      <div class="part" style="grid-template-columns:1fr 1fr;margin-top:10px">${selTipoDoc('tipoDocDet')}
        <label class="filebtn" style="margin:0"><input type="file" multiple data-act="subirDoc" data-activo="${a.id}">+ Adjuntar archivos</label></div>
      <p class="err" id="errDoc"></p></section>
    <section><h3>Cálculo año a año</h3>${tablaProyeccion(a)}</section>
    <div class="actions"><button class="danger" data-act="borrar" data-id="${a.id}">Eliminar</button><button data-act="editar" data-id="${a.id}">Editar</button><button class="primary" data-act="cerrar">Cerrar</button></div>`);
}

function formActivo(a) {
  const cat = a.categoria, inmo = cat !== 'acciones';
  const parts = a.id ? partsDe(a) : [];
  const optTit = sel => D.titulares.map(t => `<option value="${t.id}" ${sel === t.id ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('');
  const filaPart = (p = {}) => `<div class="part"><select name="pt">${optTit(p.titular_id)}</select><input name="pp" type="number" step="0.01" min="0" max="100" value="${p.porcentaje ?? 100}"><button type="button" class="sm ghost" data-act="quitarPart">✕</button></div>`;
  window.__filaPart = filaPart;
  const i = (n, l, t = 'text', extra = '') => `<label>${l}<input name="${n}" type="${t}" value="${esc(a[n] ?? '')}" ${extra}></label>`;
  abrir(`<form id="fA"><h2>${a.id ? 'Editar' : 'Nuevo'} · ${CATS[cat]}</h2>
    ${i('nombre', 'Nombre', 'text', 'required')}
    <label>Estado</label>
    <div class="seg">${(cat === 'remate' ? ESTADOS : ESTADOS.filter(e => e !== 'En evaluación')).map(e =>
      `<label class="segopt"><input type="radio" name="estado" value="${e}" ${a.estado === e ? 'checked' : ''}><span>${e === 'Vendida' ? '✓ Vendida' : e}</span></label>`).join('')}</div>
    ${inmo ? `<div class="row"><label>Tipo<select name="tipo_terreno"><option value="eriazo" ${a.tipo_terreno === 'eriazo' ? 'selected' : ''}>Terreno eriazo</option>
      <option value="construccion" ${a.tipo_terreno === 'construccion' ? 'selected' : ''}>Con construcción</option></select></label>
      ${i('comuna', 'Comuna')}${i('rol_sii', 'Rol SII')}</div>
      ${i('direccion', 'Dirección')}
      <div class="row">${i('m2_terreno', 'm² terreno', 'number', 'step="any"')}${i('m2_construidos', 'm² construidos', 'number', 'step="any"')}</div>`
    : `<div class="row">${i('ticker', 'Ticker')}${i('cantidad', 'Cantidad', 'number', 'step="any"')}</div>`}
    <div class="row">${i('fecha_compra', cat === 'remate' ? 'Fecha remate / adjudicación' : 'Fecha de compra', 'date', 'required')}${i('valor_compra', 'Valor de compra CLP', 'number', 'min="0" required')}</div>
    <div class="row">${i('fecha_venta_planificada', 'Fecha de venta planificada', 'date')}<span></span></div>
    <div class="pv">
      <label style="margin-top:0">Plusvalía anual estimada (%) · se suma al IPC de cada año desde la compra</label>
      <div class="pvrow">${[0, 5, 10, 15, 20].map(v => `<button type="button" class="sm pvbtn" data-act="pv" data-v="${v}">${v}%</button>`).join('')}
        <input type="range" name="pv_range" min="0" max="30" step="0.5" value="${tienePv(a) ? a.plusvalia_anual : 0}">
        <input type="number" name="plusvalia_anual" step="0.1" min="-50" max="200" placeholder="—" value="${tienePv(a) ? a.plusvalia_anual : ''}" class="ipc"></div>
      <div id="pvPrev" class="note"></div>
      <details ${!tienePv(a) && a.valor_estimado ? 'open' : ''}><summary class="note">O fijar un valor estimado en pesos (se usa solo si dejas el % vacío)</summary>
        ${i('valor_estimado', 'Valor estimado fijo CLP', 'number', 'min="0"')}</details>
    </div>
    <div id="ventaBox" class="pv venta" ${a.estado === 'Vendida' ? '' : 'hidden'}>
      <b class="green">Venta cerrada</b> <small class="muted">· este monto pasa a la caja disponible del Resumen</small>
      <div class="row">${i('fecha_venta_real', 'Fecha de cierre de la venta', 'date')}${i('valor_venta', 'Valor de venta real (cierre) CLP', 'number', 'min="0"')}</div>
    </div>
    <label>Notas<textarea name="notas" rows="2">${esc(a.notas || '')}</textarea></label>
    <h3 style="margin-top:14px">Documentos de la propiedad</h3>
    ${a.id ? `<div id="docsLista">${listaDocs(a)}</div>` : ''}
    <div class="row"><label>Tipo de documento${selTipoDoc('tipo_doc_nuevo')}</label>
      <label>Archivos (escritura, certificados, planos, fotos…)<input type="file" name="docs" multiple></label></div>
    <p class="note" style="margin-top:0">Se suben al guardar. Máximo 50 MB por archivo.</p>
    <h3 style="margin-top:14px">Titulares y participación (%)</h3>
    ${D.titulares.length ? `<div id="parts">${(parts.length ? parts : [{}]).map(filaPart).join('')}</div><button type="button" class="sm" data-act="addPart">+ Titular</button>`
      : '<p class="err">Primero crea un titular en la pestaña "Titulares y sociedades".</p>'}
    <p class="err" id="errA"></p>
    <div class="actions"><button type="button" data-act="cerrar">Cancelar</button><button class="primary">Guardar</button></div></form>`);
  const fA = $('#fA');
  const pvPreview = () => {
    const x = { valor_compra: num(fA.valor_compra.value), fecha_compra: fA.fecha_compra.value, plusvalia_anual: fA.plusvalia_anual.value };
    fA.querySelectorAll('.pvbtn').forEach(b => b.classList.toggle('active', x.plusvalia_anual !== '' && +b.dataset.v === +x.plusvalia_anual));
    if (x.plusvalia_anual === '' || !x.valor_compra || !x.fecha_compra) { $('#pvPrev').textContent = x.plusvalia_anual === '' ? 'Sin % fijado.' : 'Completa fecha y valor de compra para ver el cálculo.'; return; }
    const plan = fA.fecha_venta_planificada.value;
    $('#pvPrev').innerHTML = `Valor estimado hoy: <b class="green">${money(estimadoA(x, hoyISO()))}</b>` +
      (plan ? ` · a la venta planificada (${fecha(plan)}): <b class="green">${money(estimadoA(x, plan))}</b>` : '') +
      `<br>IPC de cada año + ${pct(+x.plusvalia_anual)} de plusvalía anual. Año a año: ` +
      proyeccion(x, plan && plan > hoyISO() ? plan : hoyISO()).tramos.map(t => `${t.anio}${t.dias < t.diasAnio ? ` (${t.dias} días)` : ''}: ${money(t.valorEst)}`).join(' · ');
  };
  fA.addEventListener('change', e => { if (e.target.name === 'estado') $('#ventaBox').hidden = e.target.value !== 'Vendida'; });
  fA.addEventListener('input', e => {
    if (e.target.name === 'pv_range') fA.plusvalia_anual.value = e.target.value;
    if (e.target.name === 'plusvalia_anual' && e.target.value !== '') fA.pv_range.value = e.target.value;
    pvPreview();
  });
  fA.addEventListener('click', e => {
    const b = e.target.closest('[data-act=pv]'); if (!b) return;
    fA.plusvalia_anual.value = b.dataset.v; fA.pv_range.value = b.dataset.v; pvPreview();
  });
  pvPreview();
  fA.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), row = { ...a };
    for (const [k, v] of f.entries()) if (!['pt', 'pp', 'docs', 'tipo_doc_nuevo', 'pv_range'].includes(k)) row[k] = v === '' ? null : v;
    for (const k of ['valor_compra', 'valor_estimado', 'valor_venta', 'm2_terreno', 'm2_construidos', 'cantidad', 'plusvalia_anual']) if (k in row) row[k] = num(row[k]);
    const pts = f.getAll('pt'), pps = f.getAll('pp').map(Number);
    const filas = pts.map((t, k) => ({ titular_id: t, porcentaje: pps[k] })).filter(p => p.porcentaje > 0);
    const total = filas.reduce((s, p) => s + p.porcentaje, 0);
    const err = m => ($('#errA').textContent = m);
    if (!filas.length || Math.abs(total - 100) > 0.01) return err(`Las participaciones deben sumar 100% (suman ${total}%).`);
    if (new Set(filas.map(p => p.titular_id)).size !== filas.length) return err('Un titular aparece dos veces.');
    if (row.fecha_venta_planificada && row.fecha_venta_planificada < row.fecha_compra) return err('La venta planificada es anterior a la compra.');
    if (row.estado === 'Vendida') {
      if (!row.fecha_venta_real || !row.valor_venta) return err('Para marcarla como vendida indica la fecha de cierre y el valor de venta real.');
      if (row.fecha_venta_real < row.fecha_compra) return err('La fecha de venta es anterior a la compra.');
    } else { row.fecha_venta_real = null; row.valor_venta = null; }
    try {
      const saved = await store.upsert('activos', row);
      await store.replaceParticipaciones(saved.id, filas);
      const archivos = f.getAll('docs').filter(x => x && x.size);
      for (const [n, file] of archivos.entries()) {
        err(`Subiendo documento ${n + 1} de ${archivos.length}: ${file.name}…`);
        await store.uploadDoc(saved.id, file, f.get('tipo_doc_nuevo'));
      }
      await recargar(); dlg.close();
    } catch (x) { err(x.message || String(x)); }
  };
}

function formTitular(t = { tipo: 'persona' }) {
  abrir(`<form id="fT"><h2>${t.id ? 'Editar' : 'Nuevo'} titular</h2>
    <div class="row"><label>Nombre<input name="nombre" required value="${esc(t.nombre || '')}"></label>
    <label>Tipo<select name="tipo">${Object.entries(TIPOS_TITULAR).map(([k, l]) => `<option value="${k}" ${t.tipo === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>RUT<input name="rut" value="${esc(t.rut || '')}"></label></div>
    <label>Notas<textarea name="notas" rows="2">${esc(t.notas || '')}</textarea></label><p class="err" id="errT"></p>
    <div class="actions">${t.id ? `<button type="button" class="danger" data-act="borrarTit" data-id="${t.id}">Eliminar</button>` : ''}
    <button type="button" data-act="cerrar">Cancelar</button><button class="primary">Guardar</button></div></form>`);
  $('#fT').onsubmit = async e => {
    e.preventDefault();
    try { await store.upsert('titulares', { ...t, ...Object.fromEntries(new FormData(e.target)) }); await recargar(); dlg.close(); }
    catch (x) { $('#errT').textContent = x.message; }
  };
}

function formComprador(c) {
  abrir(`<form id="fC"><h2>${c.id ? 'Editar' : 'Nuevo'} posible comprador</h2>
    <div class="row"><label>Nombre<input name="nombre" required value="${esc(c.nombre || '')}"></label><label>Contacto<input name="contacto" value="${esc(c.contacto || '')}"></label></div>
    <div class="row"><label>Oferta CLP<input name="oferta" type="number" min="0" value="${c.oferta ?? ''}"></label>
    <label>Estado<select name="estado">${EST_COMPRADOR.map(e => `<option ${c.estado === e ? 'selected' : ''}>${e}</option>`).join('')}</select></label>
    <label>Fecha<input name="fecha" type="date" value="${c.fecha || hoyISO()}"></label></div>
    <label>Notas<textarea name="notas" rows="2">${esc(c.notas || '')}</textarea></label><p class="err" id="errC"></p>
    <div class="actions">${c.id ? `<button type="button" class="danger" data-act="borrarComp" data-id="${c.id}">Eliminar</button>` : ''}
    <button type="button" data-act="ver" data-id="${c.activo_id}">Volver</button><button class="primary">Guardar</button></div></form>`);
  $('#fC').onsubmit = async e => {
    e.preventDefault();
    const row = { ...c, ...Object.fromEntries(new FormData(e.target)) };
    row.oferta = num(row.oferta);
    try { await store.upsert('compradores', row); await recargar(); verActivo(c.activo_id); }
    catch (x) { $('#errC').textContent = x.message; }
  };
}

// ---------- eventos ----------
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const { act, k, id } = el.dataset;
  if (el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
  const confirmar = m => confirm(m);
  try {
    if (act === 'tab') { ui.tab = k; ui.tipo = ''; ui.estado = ''; render(); calc(); }
    else if (act === 'ver') verActivo(id);
    else if (act === 'cerrar') dlg.close();
    else if (act === 'nuevo') formActivo({ categoria: k, estado: k === 'remate' ? 'En evaluación' : 'En cartera', tipo_terreno: k === 'acciones' ? null : 'eriazo' });
    else if (act === 'editar') formActivo(D.activos.find(a => a.id === id));
    else if (act === 'borrar' && confirmar('¿Eliminar este activo, sus participaciones y compradores?')) { await store.remove('activos', id); await recargar(); dlg.close(); }
    else if (act === 'addPart') $('#parts').insertAdjacentHTML('beforeend', window.__filaPart({ porcentaje: 0 }));
    else if (act === 'quitarPart') el.closest('.part').remove();
    else if (act === 'abrirDoc') {
      const d = D.documentos.find(x => x.id === id);
      const w = window.open('', '_blank');
      const url = await store.docUrl(d.path);
      if (w) w.location.href = url; else location.href = url;
    }
    else if (act === 'borrarDoc') {
      const d = D.documentos.find(x => x.id === id);
      if (confirmar(`¿Eliminar el documento "${d.nombre}"?`)) {
        await store.removeDoc(d); await recargar();
        const lista = $('#docsLista'); if (lista) lista.innerHTML = listaDocs({ id: d.activo_id });
      }
    }
    else if (act === 'editTit') formTitular(id ? D.titulares.find(t => t.id === id) : undefined);
    else if (act === 'borrarTit') {
      if (D.participaciones.some(p => p.titular_id === id)) return alert('Este titular tiene participaciones. Reasígnalas antes de eliminarlo.');
      if (confirmar('¿Eliminar titular?')) { await store.remove('titulares', id); await recargar(); dlg.close(); }
    }
    else if (act === 'editComp') formComprador(id ? D.compradores.find(c => c.id === id) : { activo_id: el.dataset.activo, estado: 'Interesado' });
    else if (act === 'borrarComp') { const c = D.compradores.find(x => x.id === id); if (confirmar('¿Eliminar comprador?')) { await store.remove('compradores', id); await recargar(); verActivo(c.activo_id); } }
    else if (act === 'ipcAdd') {
      const max = Math.max(...D.ipc_anual.map(r => r.anio));
      await store.upsert('ipc_anual', { anio: max + 1, variacion: ui.ipcFuturo, estimado: true, fuente: 'Estimado' }); await recargar();
    }
  } catch (x) { alert(x.message || x); }
});

document.addEventListener('change', async e => {
  const el = e.target, act = el.dataset?.act;
  try {
    if (act === 'filtro') { ui[el.dataset.k] = el.value; render(); }
    else if (act === 'subirDoc') {
      const files = [...el.files], activo = el.dataset.activo, tipo = dlg.querySelector('[name=tipoDocDet]').value;
      const msg = $('#errDoc');
      let fallo = '';
      try {
        for (const [n, file] of files.entries()) { msg.textContent = `Subiendo ${n + 1} de ${files.length}: ${file.name}…`; await store.uploadDoc(activo, file, tipo); }
      } catch (x) { fallo = 'No se pudo subir: ' + (x.message || x); }
      await recargar(); verActivo(activo);
      $('#errDoc').textContent = fallo;
    }
    else if (act === 'ipcFuturo') { ui.ipcFuturo = Number(el.value) || 0; try { localStorage.setItem('rabat-ipc-futuro', ui.ipcFuturo); } catch {} render(); calc(); }
    else if (act === 'ipcEdit' || act === 'ipcEst') {
      const r = D.ipc_anual.find(x => x.anio === +el.dataset.anio);
      const row = { ...r, ...(act === 'ipcEdit' ? { variacion: Number(el.value), fuente: 'Editado' } : { estimado: el.checked }) };
      await store.upsert('ipc_anual', row); await recargar();
    }
  } catch (x) { alert(x.message || x); }
});
document.addEventListener('input', e => { if (e.target.closest('#calc')) calc(); });

async function recargar() { D = await store.loadAll(); render(); calc(); }

// ---------- inicio ----------
function login() {
  $('#app').innerHTML = `<form id="fL" class="card login"><h2>Ingresar</h2>
    <label>Email<input name="email" type="email" required autocomplete="username"></label>
    <label>Contraseña<input name="password" type="password" required autocomplete="current-password"></label>
    <p class="err" id="errL"></p><button class="primary" style="width:100%">Entrar</button></form>`;
  $('#fL').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try { await store.signIn(f.get('email'), f.get('password')); await iniciar(); }
    catch (x) { $('#errL').textContent = 'No se pudo ingresar: ' + x.message; }
  };
}

async function iniciar() {
  try { ui.ipcFuturo = Number(localStorage.getItem('rabat-ipc-futuro')) || 3.0; } catch {}
  const ses = await store.session();
  if (!ses) return login();
  $('#modo').textContent = store.modo === 'demo' ? 'MODO DEMO · datos guardados solo en este navegador' : ses.user.email;
  const salir = $('#salir');
  salir.hidden = false;
  salir.textContent = store.modo === 'demo' ? 'Restaurar datos de ejemplo' : 'Cerrar sesión';
  salir.onclick = async () => {
    if (store.modo === 'demo') { if (confirm('¿Borrar tus cambios y volver a los datos de ejemplo?')) { store.reset(); await recargar(); } }
    else { await store.signOut(); salir.hidden = true; login(); }
  };
  await recargar();
}

store = await crearStore();
iniciar().catch(x => { $('#app').innerHTML = `<p class="err">Error al cargar: ${esc(x.message)}</p>`; });
