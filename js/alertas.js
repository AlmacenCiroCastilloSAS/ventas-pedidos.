/* ==========================================================================
 *  Ventas y Pedidos · Alertas de facturación (administradores, PC y celular)
 *  IVA (sin IVA, tarifa no válida, IVA inconsistente) y facturas pendientes
 *  ante la DIAN, con las reglas de Auditoria Contable › Parametros.
 *  Se carga después de contabilidad.js y usa sus utilidades.
 * ========================================================================== */

S.af = {
  res: {},            // fecha -> respuesta del script
  fecha: '',
  cargando: false,
  guardando: false,
  error: '',
  filtro: 'abiertas',
  abierta: '',        // clave con el detalle abierto (PC)
  det: '',            // clave del detalle (celular)
  nota: '',           // observación al marcar como revisada
  enviando: '',       // clave que se está marcando
  pendientes: null,   // alertas abiertas de hoy (para el número del menú)
};

const ICA = {
  alerta: (t) => I('<path d="M12 3l9.5 16.5h-19z"/><path d="M12 10v4"/><circle cx="12" cy="17" r=".6"/>', t || 26, 2.4),
  ojo: (t) => I('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', t || 20, 2.4),
  copiar: (t) => I('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>', t || 20, 2.4),
  recargar: (t) => I('<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>', t || 22, 2.6),
};

const AF_TIPO = {
  'Sin IVA': 'iva', 'Tarifa no válida': 'iva', 'IVA inconsistente': 'iva', 'Pendiente DIAN': 'dian',
};
const afClase = (a) => (a.estado === 'Con nota crédito' ? 'nota' : a.estado === 'Resuelta' || a.estado === 'Revisada' ? 'ok' : a.tipo === 'DIAN' ? 'dian' : 'iva');
const afEtiqueta = (a) => (a.estado === 'Con nota crédito' ? 'Con nota crédito' : a.estado === 'Resuelta' ? 'Resuelta' : a.estado === 'Revisada' ? 'Revisada' : a.alerta);
const afAbierta = (a) => a.estado === 'Abierta';

function afActual() { return S.af.res[S.af.fecha] || null; }

function afConteos(R) {
  const L = R ? R.alertas : [];
  const iva = L.filter((a) => a.tipo === 'IVA' && afAbierta(a));
  const dian = L.filter((a) => a.tipo === 'DIAN' && afAbierta(a));
  return {
    iva, dian,
    nota: L.filter((a) => a.estado === 'Con nota crédito'),
    resueltas: L.filter((a) => a.estado === 'Resuelta' || a.estado === 'Revisada'),
    abiertas: L.filter(afAbierta),
  };
}

function afFiltradas(R) {
  const K = afConteos(R);
  return { abiertas: K.abiertas, iva: K.iva, dian: K.dian, nota: K.nota, resueltas: K.resueltas }[S.af.filtro] || K.abiertas;
}

/* --------------------------------------------------------------- Servidor */

async function cargarAlertas(forzar) {
  const A = S.af;
  const fecha = A.fecha;
  if (A.cargando) return;
  A.cargando = true; A.error = ''; render();
  try {
    const r = await api('alertasFacturacion', { fecha, forzar: !!forzar });
    afRecibir(r);
  } catch (e) {
    if (e.codigo === 'NO_AUTORIZADO') S.sesionVencida = true;
    A.error = e.codigo === 'RED' ? 'No se pudo conectar. Se muestra lo último consultado.' : e.message;
  } finally {
    A.cargando = false; render();
  }
}

function afRecibir(r) {
  const A = S.af;
  delete r.ok;
  A.res[r.dia] = r;
  if (r.dia === r.hoy) {
    A.pendientes = r.alertas.filter(afAbierta).length;
    Almacen.guardar('alertas', { res: r, pendientes: A.pendientes }).catch(() => {});
  }
}

/* ------------------------------------------------------------------ Vistas */

function afTarjetas(R, movil) {
  const K = afConteos(R);
  const sub = (lista) => {
    const n = {}; lista.forEach((a) => a.alerta.split(' y ').forEach((x) => { n[x] = (n[x] || 0) + 1; }));
    const t = { 'Sin IVA': 'sin IVA', 'Tarifa no válida': 'tarifa no válida', 'IVA inconsistente': 'IVA inconsistente' };
    return Object.keys(n).map((k) => n[k] + ' ' + (t[k] || k)).join(' · ');
  };
  const anteriores = K.dian.filter((a) => a.fecha < R.dia);
  const vieja = K.dian.reduce((m, a) => Math.max(m, a.dias || 0), 0);
  const t = (clase, filtro, titulo, n, texto) => `<button type="button" class="af-kpi ${clase} ${S.af.filtro === filtro ? 'sel' : ''}" data-accion="afFiltro" data-v="${filtro}" aria-pressed="${S.af.filtro === filtro}">
      <span class="t">${titulo}</span><b>${n}</b>${movil ? '' : `<span class="s">${texto}</span>`}</button>`;
  return `<section class="af-kpis">
    ${t('iva', 'iva', 'IVA por revisar', K.iva.length, K.iva.length ? h(sub(K.iva)) : 'Sin alertas de IVA')}
    ${t('dian', 'dian', 'Pendientes DIAN', K.dian.length, K.dian.length ? (anteriores.length ? `${anteriores.length} de días anteriores · ` : '') + `la más vieja: ${vieja === 0 ? 'hoy' : vieja + (vieja === 1 ? ' día' : ' días')}` : 'Todas aceptadas')}
    ${t('nota', 'nota', 'Con nota crédito', K.nota.length, K.nota.length ? 'Revisa que la nota corrija el IVA' : 'Ninguna')}
    ${t('ok', 'resueltas', R.dia === R.hoy ? 'Resueltas hoy' : 'Resueltas', K.resueltas.length, K.resueltas.length ? 'Aceptadas o revisadas' : 'Ninguna todavía')}
  </section>`;
}

function afChips(R) {
  const K = afConteos(R);
  const c = (v, t, n) => `<button type="button" class="chip ${S.af.filtro === v ? 'sel' : ''}" data-accion="afFiltro" data-v="${v}" aria-pressed="${S.af.filtro === v}">${t} (${n})</button>`;
  return `<div class="af-chips" role="group" aria-label="Mostrar">${c('abiertas', 'Abiertas', K.abiertas.length)}${c('iva', 'IVA', K.iva.length)}${c('dian', 'DIAN', K.dian.length)}${c('nota', 'Con nota', K.nota.length)}${c('resueltas', 'Resueltas', K.resueltas.length)}</div>`;
}

const afDias = (a) => (a.estado === 'Resuelta' || a.estado === 'Revisada' ? '—' : a.dias ? a.dias + (a.dias === 1 ? ' día' : ' días') : 'hoy');
const afQue = (a) => (a.estado === 'Con nota crédito' ? `${h(a.detalle)} · <b>ya tiene ${h(a.notas.join(', ') || 'nota crédito')}</b>`
  : a.estado === 'Resuelta' || a.estado === 'Revisada' ? `${h(a.como || a.estado)}${a.resuelta ? ' · ' + h(a.resuelta.slice(11) || a.resuelta) : ''}`
    : h(a.detalle) + (a.motivo ? `<br><b>Motivo DIAN:</b> ${h(a.motivo)}` : ''));

function afBotones(a) {
  return `<div class="af-botones">
    ${a.url ? `<a class="btn-borde chico" href="${h(a.url)}" target="_blank" rel="noopener">${ICA.ojo(18)} Ver factura</a>` : ''}
    <button type="button" class="btn-borde chico" data-accion="afCopiar" data-f="${h(a.factura)}">${ICA.copiar(18)} Copiar ${h(a.factura)}</button>
  </div>`;
}

function afLineas(a) {
  if (!a.lineas || !a.lineas.length) return '';
  return `<table class="af-lineas"><thead><tr><th>Código</th><th>Producto</th><th class="num">Cant.</th><th class="num">Base</th><th class="num">% IVA</th><th class="num">IVA</th><th>Revisión</th></tr></thead>
    <tbody>${a.lineas.map((l) => `<tr class="${l.revision === 'OK' ? '' : 'mala'}"><td>${h(l.codigo)}</td><td>${h(l.desc)}</td><td class="num">${fmt(l.cant)}</td>
      <td class="num">${pesos(l.base)}</td><td class="num">${fmt(l.pct)}</td><td class="num">${pesos(l.iva)}</td>
      <td class="rev">${l.revision === 'OK' ? 'OK' : h(l.revision)}</td></tr>`).join('')}</tbody></table>`;
}

function afRevisar(a) {
  if (a.tipo !== 'IVA' || !(a.estado === 'Abierta' || a.estado === 'Con nota crédito')) {
    return a.estado === 'Revisada' ? `<p class="pequeno tenue">Revisada por ${h(a.revisadaPor || '—')}${a.obs ? ': ' + h(a.obs) : ''}</p>` : '';
  }
  const env = S.af.enviando === a.clave;
  return `<div class="af-revisar">
    <label for="af-nota-${h(a.clave)}">Observación (opcional)</label>
    <textarea id="af-nota-${h(a.clave)}" rows="2" maxlength="300" data-af="nota" placeholder="Ej.: producto exento, falta agregarlo a la lista">${h(S.af.nota)}</textarea>
    <button type="button" class="btn verde" data-accion="afRevisada" data-c="${h(a.clave)}" ${env ? 'disabled' : ''}>${env ? 'Guardando…' : 'Marcar como revisada'}</button>
    <span class="pequeno tenue">Úsalo cuando la alerta no se cierre con una nota crédito. Queda registrado en la pestaña Alertas_Facturacion.</span>
  </div>`;
}

function afReglasTxt(R) {
  const g = R.reglas;
  return `Reglas de <b>Auditoria Contable › Parametros</b>: tarifas ${g.tarifas.map((x) => x + ' %').join(' y ')} · exentos ${g.exentos.length ? h(g.exentos.join(', ')) : 'ninguno'} · aceptadas: ${h(g.estados.join(', '))} · tolerancia ${pesos(g.tolerancia)}`;
}

function afCierreTxt(R) {
  return R.ultimoCierre ? `Último cierre: <b>${h(fechaCortaISO(R.ultimoCierre.slice(0, 10)))} ${h(R.ultimoCierre.slice(11))}</b> · guardado en Alertas_Facturacion` : 'Todavía no hay cierres guardados';
}

/* PC */
VISTAS.alertas = () => {
  if (!esAdmin()) {
    return { barra: barra('Alertas de facturación', 'Solo administradores'), cuerpo: '<div class="tarjeta amarilla"><h2>Solo para administradores</h2><p>Las alertas de facturación las revisa un administrador.</p></div>' };
  }
  return esPC() ? afVistaPC() : afVistaMovil();
};

function afVistaPC() {
  const A = S.af, R = afActual();
  const base = (contenido) => ({
    completo: true,
    clase: 'conta-cuerpo',
    barra: barra('Contabilidad', 'Alertas de facturación', { clase: 'verde' }),
    cuerpo: `<div class="conta">${navConta('alertas')}<div class="conta-main"><div class="conta-col af-col">${contenido}</div></div></div>`,
  });
  const barraFecha = `<section class="panel fila-sup af-fecha">
      <div class="campo-pc"><label for="af-f">Día</label><input id="af-f" type="date" max="${hoyISO()}" value="${h(A.fecha)}" data-af="fecha">
        ${A.fecha === hoyISO() ? '<span class="pastilla-hoy">Hoy</span>' : '<button type="button" class="btn-borde chico-hoy" data-accion="afHoy">Volver a hoy</button>'}</div>
      <span class="tenue">${R ? `${R.revisadas} factura${R.revisadas === 1 ? '' : 's'} revisada${R.revisadas === 1 ? '' : 's'} · consultado ${h(hora(R.consultado))}` : ''}</span>
      <span class="grow"></span>
      ${R ? `<span class="pequeno tenue">${afCierreTxt(R)}</span>` : ''}
      <button type="button" class="btn-borde" data-accion="afActualizar" ${A.cargando ? 'disabled' : ''}>${A.cargando ? 'Consultando Siigo…' : 'Actualizar desde Siigo'}</button>
    </section>`;
  if (!R) {
    return base(barraFecha + (A.error ? `<div class="tarjeta alerta"><b>${h(A.error)}</b></div>` : '<p class="tenue">Consultando las facturas del día en Siigo…</p>'));
  }
  const lista = afFiltradas(R);
  const filas = lista.map((a) => {
    const abierta = A.abierta === a.clave;
    return `<tr class="af-f ${afClase(a)} ${abierta ? 'abierta' : ''}" data-accion="afAbrir" data-c="${h(a.clave)}" tabindex="0" aria-expanded="${abierta}">
      <td><span class="af-pill ${afClase(a)}">${h(afEtiqueta(a))}</span></td>
      <td><b>${h(a.factura)}</b></td><td class="tenue">${h(fechaCortaISO(a.fecha))}</td>
      <td>${h(a.nombre)}</td><td class="num">${pesos(a.valor)}</td>
      <td class="af-que">${afQue(a)}</td><td class="num"><b>${afDias(a)}</b></td>
      <td class="af-flecha">${abierta ? '▴' : '▾'}</td></tr>
      ${abierta ? `<tr class="af-det ${afClase(a)}"><td colspan="8"><div class="af-det-caja">
        <div class="af-det-cab"><span><b>${h(a.factura)}</b> · ${h(a.nombre)} · ${pesos(a.valor)}${a.creado ? ' · creada ' + h(a.creado) : ''} · estado DIAN: <b>${h(a.estadoDian || '—')}</b></span><span class="grow"></span>${afBotones(a)}</div>
        ${afLineas(a)}
        ${afRevisar(a)}
      </div></td></tr>` : ''}`;
  }).join('');
  return base(`${barraFecha}
    ${A.error ? `<div class="tarjeta alerta" style="padding:10px 12px"><b>${h(A.error)}</b></div>` : ''}
    ${R.avisos.length ? `<div class="tarjeta amarilla" style="padding:10px 12px">${R.avisos.map((x) => `<span>${h(x)}</span>`).join('<br>')}</div>` : ''}
    ${afTarjetas(R, false)}
    <div class="af-filtros">${afChips(R)}<span class="grow"></span><span class="pequeno tenue">${afReglasTxt(R)}</span></div>
    <section class="af-tabla">${lista.length ? `<table>
      <thead><tr><th>Alerta</th><th>Factura</th><th>Fecha</th><th>Cliente</th><th class="num">Valor</th><th>Qué pasa</th><th class="num">Días</th><th></th></tr></thead>
      <tbody>${filas}</tbody></table>` : `<p class="af-vacio">${S.af.filtro === 'abiertas' ? 'No hay alertas abiertas. Todas las facturas tienen el IVA bien y están aceptadas por la DIAN.' : 'No hay facturas en este grupo.'}</p>`}</section>
    <div class="af-pie"><span class="pequeno tenue">Las pendientes DIAN siguen apareciendo cada día hasta que la DIAN las acepte. Las de IVA se cierran con una nota crédito o al marcarlas como revisadas.</span>
      <span class="grow"></span><span class="pequeno tenue">Cierre automático 9:00 p. m.</span>
      <button type="button" class="btn-borde chico" data-accion="afGuardar" ${A.guardando ? 'disabled' : ''}>${A.guardando ? 'Guardando…' : 'Guardar ahora'}</button></div>`);
}

/* Celular */
function afVistaMovil() {
  const A = S.af, R = afActual();
  const sub = R ? `Facturación · ${A.fecha === hoyISO() ? 'hoy' : fechaCortaISO(A.fecha)} ${hora(R.consultado)}` : 'Facturación · consultando Siigo…';
  if (!R) {
    return { barra: barra('Alertas', sub), cuerpo: A.error ? `<div class="tarjeta alerta"><b>${h(A.error)}</b></div>` : '<p class="tenue">Consultando las facturas del día en Siigo…</p>' };
  }
  const lista = afFiltradas(R);
  return {
    barra: barra('Alertas', sub),
    cuerpo: `${A.error ? `<div class="tarjeta alerta"><b>${h(A.error)}</b></div>` : ''}
      ${afTarjetas(R, true)}
      ${afChips(R)}
      ${lista.length ? lista.map((a) => `<button type="button" class="af-ficha ${afClase(a)}" data-accion="afVer" data-c="${h(a.clave)}">
        <span class="fila1"><span class="af-pill ${afClase(a)}">${h(afEtiqueta(a))}</span><span class="grow"></span><span class="dias">${afDias(a)}</span></span>
        <span class="fila2"><b>${h(a.factura)}</b><span class="grow"></span><b>${pesos(a.valor)}</b></span>
        <span class="cli">${h(a.nombre)}</span>
        <span class="que">${a.estado === 'Con nota crédito' ? 'Ya tiene ' + h(a.notas.join(', ') || 'nota crédito') : h(a.estado === 'Abierta' ? a.detalle : (a.como || a.estado))}</span>
      </button>`).join('') : `<p class="af-vacio">${A.filtro === 'abiertas' ? 'No hay alertas abiertas.' : 'No hay facturas en este grupo.'}</p>`}
      <p class="pequeno tenue">Toca una factura para ver sus líneas. Cierre automático a las 9:00 p. m.</p>`,
    pie: `<button type="button" class="btn sec" data-accion="afActualizar" ${A.cargando ? 'disabled' : ''}>${ICA.recargar()} ${A.cargando ? 'Consultando Siigo…' : 'Actualizar desde Siigo'}</button>`,
  };
}

VISTAS.alertaDet = () => {
  const R = afActual();
  const a = R && R.alertas.find((x) => x.clave === S.af.det);
  if (!a) return { barra: barra('Alerta', ''), cuerpo: '<p class="tenue">Esta alerta ya no está en la lista.</p>' };
  return {
    barra: barra(a.factura, `${fechaCortaISO(a.fecha)}${a.creado ? ' · creada ' + a.creado : ''}`),
    cuerpo: `<section class="af-ficha-det ${afClase(a)}">
        <span class="af-pill ${afClase(a)}">${h(afEtiqueta(a))}</span>
        <b>${a.estado === 'Abierta' ? h(a.detalle) : h(a.como || a.estado)}</b>
        ${a.motivo ? `<span><b>Motivo DIAN:</b> ${h(a.motivo)}</span>` : ''}
        ${a.estado === 'Con nota crédito' ? `<span>Ya tiene ${h(a.notas.join(', '))}. Revisa que la nota corrija el IVA.</span>` : ''}
      </section>
      <section class="af-datos">
        <div><span>Cliente</span><b>${h(a.nombre)}</b></div>
        <div><span>Valor</span><b>${pesos(a.valor)}</b></div>
        <div><span>Estado DIAN</span><b>${h(a.estadoDian || '—')}</b></div>
        <div><span>Días</span><b>${afDias(a)}</b></div>
      </section>
      ${afBotones(a)}
      ${a.lineas && a.lineas.length ? `<h2 class="af-h2">Líneas de la factura</h2>
        ${a.lineas.map((l) => `<div class="af-linea ${l.revision === 'OK' ? '' : 'mala'}">
          <span class="fila1"><b>${h(l.desc)}</b><span class="grow"></span><span class="rev">${l.revision === 'OK' ? 'OK' : h(l.revision)}</span></span>
          <span class="tenue">${fmt(l.cant)} und · base ${pesos(l.base)} · IVA ${fmt(l.pct)} % ${pesos(l.iva)}</span></div>`).join('')}` : ''}
      ${afRevisar(a)}`,
  };
};

/* ---------------------------------------------------------------- Acciones */

Object.assign(ACCIONES, {
  async irAlertas() {
    const A = S.af;
    if (!A.fecha) A.fecha = hoyISO();
    if (!A.res[A.fecha] && A.fecha === hoyISO()) {
      try { const g = await Almacen.leer('alertas'); if (g && g.res && g.res.dia === A.fecha) A.res[A.fecha] = g.res; } catch (e) { /* sin memoria */ }
    }
    if (vista() !== 'alertas') ir('alertas'); else render();
    cargarAlertas(false);
  },
  afActualizar() { cargarAlertas(true); },
  afHoy() { S.af.fecha = hoyISO(); S.af.abierta = ''; render(); cargarAlertas(false); },
  afFiltro(d) { S.af.filtro = d.v; S.af.abierta = ''; render(); },
  afAbrir(d) { S.af.abierta = S.af.abierta === d.c ? '' : d.c; S.af.nota = ''; render(); },
  afVer(d) { S.af.det = d.c; S.af.nota = ''; ir('alertaDet'); },
  async afCopiar(d) {
    try { await navigator.clipboard.writeText(d.f); aviso(d.f + ' copiado. Pégalo en el buscador de Siigo.'); }
    catch (e) { aviso('No se pudo copiar. El número es ' + d.f, true); }
  },
  async afGuardar() {
    const A = S.af;
    if (A.guardando) return;
    A.guardando = true; render();
    try {
      const r = await api('alertasGuardar', { fecha: A.fecha });
      const n = r.nuevas, c = r.cambios;
      afRecibir(r);
      aviso(`Guardado en Alertas_Facturacion: ${n} nueva${n === 1 ? '' : 's'}, ${c} cambio${c === 1 ? '' : 's'} de estado.`);
    } catch (e) {
      if (e.codigo === 'NO_AUTORIZADO') S.sesionVencida = true;
      aviso(e.codigo === 'RED' ? 'No se pudo guardar: sin conexión.' : e.message, true);
    } finally { A.guardando = false; render(); }
  },
  async afRevisada(d) {
    const A = S.af;
    if (A.enviando) return;
    A.enviando = d.c; render();
    try {
      const r = await api('alertaRevisada', { fecha: A.fecha, clave: d.c, nota: A.nota });
      afRecibir(r);
      A.nota = ''; A.abierta = '';
      aviso('Alerta marcada como revisada.');
      if (vista() === 'alertaDet') atras();
    } catch (e) {
      if (e.codigo === 'NO_AUTORIZADO') S.sesionVencida = true;
      aviso(e.codigo === 'RED' ? 'No se pudo guardar: sin conexión.' : e.message, true);
    } finally { A.enviando = ''; render(); }
  },
});

/* ----------------------------------------------------------------- Eventos */

appEl.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset && el.dataset.af === 'nota') S.af.nota = el.value;
});
appEl.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset && el.dataset.af === 'fecha' && el.value) {
    S.af.fecha = el.value > hoyISO() ? hoyISO() : el.value;
    S.af.abierta = '';
    render();
    cargarAlertas(false);
  }
});
appEl.addEventListener('keydown', (e) => {
  const el = e.target;
  if (el.dataset && el.dataset.accion === 'afAbrir' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); ACCIONES.afAbrir(el.dataset); }
});

// Número de alertas abiertas guardado del último uso (para el menú y el inicio).
Almacen.leer('alertas').then((g) => { if (g && typeof g.pendientes === 'number' && S.af.pendientes === null) { S.af.pendientes = g.pendientes; } }).catch(() => {});
