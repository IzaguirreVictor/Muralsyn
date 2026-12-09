// Cliente: dibuja el estado que confirma el servidor.
const $ = (selector) => document.querySelector(selector);
const lienzo = $('#lienzo');
const svg = $('#trazos');
const COLORES = ['amarillo', 'rosa', 'verde', 'celeste'];
const ESPERA_ACK = 4000;

let ws;
let sesion;
let modo = 'mover';
let estado = { version: 0, elementos: {}, historial: [] };
let arrastre = null;
let conectados = [];
const pendientes = new Map(); // opId -> temporizador

const nuevoId = () => Math.random().toString(36).slice(2, 10);

const avisar = (texto) => {
  $('#aviso').textContent = texto;
  clearTimeout(avisar.t);
  avisar.t = setTimeout(() => { $('#aviso').textContent = ''; }, 4000);
};

// --- Conexión y reconexión ---
const conectar = () => {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => {
    $('#conexion').textContent = '🟢 conectado';
    ws.send(JSON.stringify({ tipo: 'unirse', ...sesion }));
  };
  ws.onmessage = ({ data }) => {
    const mensaje = JSON.parse(data);
    manejadores[mensaje.tipo]?.(mensaje);
  };
  ws.onclose = () => {
    $('#conexion').textContent = '🔴 reconectando…';
    setTimeout(conectar, 2000);
  };
};

// Espera asíncrona con límite de tiempo: toda operación aguarda su ack
const enviarOp = (op) => {
  if (ws.readyState !== WebSocket.OPEN) {
    avisar('Sin conexión: el cambio no se envió');
    return pintar();
  }
  const opId = nuevoId();
  pendientes.set(opId, setTimeout(() => {
    pendientes.delete(opId);
    avisar('El servidor no confirmó a tiempo, resincronizando');
    ws.close();
  }, ESPERA_ACK));
  ws.send(JSON.stringify({ tipo: 'op', opId, op }));
};

const confirmado = (opId) => {
  clearTimeout(pendientes.get(opId));
  pendientes.delete(opId);
};

const manejadores = {
  estado: (m) => {
    estado = m.estado;
    document.querySelectorAll('.cursor').forEach((c) => c.remove());
    pintar();
  },
  cambio: ({ version, elemento, eliminado, registro, conflictoCon }) => {
    const elementos = { ...estado.elementos };
    if (elemento) elementos[elemento.id] = elemento;
    if (eliminado) delete elementos[eliminado];
    estado = { version, elementos, historial: [...estado.historial, registro].slice(-100) };
    pintar();
    if (conflictoCon) {
      avisar(`Conflicto: ${registro.usuario} sobrescribió un cambio de ${conflictoCon}`);
      document.getElementById(elemento?.id)?.classList.add('conflicto');
    }
  },
  ack: ({ opId }) => confirmado(opId),
  rechazo: ({ opId, mensaje, estado: vigente }) => {
    confirmado(opId);
    estado = vigente;
    pintar();
    avisar(mensaje);
  },
  error: ({ mensaje }) => avisar(mensaje),
  presencia: ({ usuarios }) => {
    conectados = usuarios;
    $('#usuarios').replaceChildren(...usuarios.map((u) => crearTexto('li', u.usuario)));
    document.querySelectorAll('.cursor').forEach((c) => {
      if (!conectados.some((u) => `cursor-${u.id}` === c.id)) c.remove();
    });
  },
  metricas: ({ aceptadas, rechazadas, conflictos }) => {
    $('#metricas').textContent = `${aceptadas} aceptadas · ${rechazadas} rechazadas · ${conflictos} conflictos`;
  },
  cursor: ({ id, usuario, x, y }) => {
    let marca = document.getElementById(`cursor-${id}`);
    if (!marca) {
      marca = crearTexto('div', usuario);
      marca.id = `cursor-${id}`;
      marca.className = 'cursor';
      lienzo.append(marca);
    }
    marca.style.transform = `translate(${x}px, ${y}px)`;
    marca.style.left = marca.style.top = '0';
  },
};

// --- Dibujo ---
const crearTexto = (etiqueta, texto) => {
  const nodo = document.createElement(etiqueta);
  nodo.textContent = texto; // nunca innerHTML con datos de usuarios
  return nodo;
};

const crearLinea = (puntos) => {
  const linea = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  linea.setAttribute('points', puntos.map((p) => `${p.x},${p.y}`).join(' '));
  return linea;
};

const crearNota = (e) => {
  const nota = document.createElement('div');
  nota.id = e.id;
  nota.className = `nota ${e.color}`;
  nota.style.left = `${e.x}px`;
  nota.style.top = `${e.y}px`;
  const texto = document.createElement('textarea');
  texto.value = e.texto;
  texto.maxLength = 200;
  // se recuerda la versión que el usuario veía al empezar a escribir
  texto.onfocus = () => { texto.dataset.base = estado.version; };
  texto.onchange = () => enviarOp({ accion: 'editar', id: e.id, texto: texto.value, versionBase: Number(texto.dataset.base) });
  texto.onblur = () => setTimeout(pintar);
  nota.append(texto, crearTexto('small', e.autor));
  return nota;
};

const pintar = () => {
  const activo = document.activeElement?.closest?.('.nota');
  const elementos = Object.values(estado.elementos);

  svg.replaceChildren(...elementos.filter((e) => e.tipo === 'trazo').map((e) => {
    const linea = crearLinea(e.puntos);
    linea.id = e.id;
    linea.setAttribute('transform', `translate(${e.x} ${e.y})`);
    return linea;
  }));

  // no se reemplaza la nota en la que se está escribiendo
  lienzo.querySelectorAll('.nota').forEach((n) => {
    if (n !== activo || !estado.elementos[n.id]) n.remove();
  });
  elementos
    .filter((e) => e.tipo === 'nota' && !document.getElementById(e.id))
    .forEach((e) => lienzo.append(crearNota(e)));

  $('#historial').replaceChildren(...[...estado.historial].reverse().map((r) =>
    crearTexto('li', `${r.usuario} ${r.accion} · ${new Date(r.fecha).toLocaleTimeString()}${r.conflictoCon ? ` ⚠ sobre ${r.conflictoCon}` : ''}`)));
};

// --- Interacción ---
const punto = (evento) => {
  const caja = lienzo.getBoundingClientRect();
  return {
    x: Math.round(evento.clientX - caja.left + lienzo.scrollLeft),
    y: Math.round(evento.clientY - caja.top + lienzo.scrollTop),
  };
};

lienzo.addEventListener('pointerdown', (ev) => {
  if (ev.target.tagName === 'TEXTAREA') return;
  const objetivo = ev.target.closest('.nota, polyline');
  const inicio = punto(ev);

  if (modo === 'borrar') {
    if (objetivo) enviarOp({ accion: 'eliminar', id: objetivo.id, versionBase: estado.version });
    return;
  }
  if (modo === 'trazo') {
    const linea = crearLinea([inicio]);
    svg.append(linea);
    arrastre = { tipo: 'trazo', puntos: [inicio], linea };
  } else if (objetivo) {
    const e = estado.elementos[objetivo.id];
    arrastre = { tipo: 'mover', id: e.id, nodo: objetivo, inicio, origen: { x: e.x, y: e.y }, destino: null, versionBase: estado.version };
  }
  if (arrastre) lienzo.setPointerCapture(ev.pointerId);
});

lienzo.addEventListener('pointermove', (ev) => {
  const p = punto(ev);
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ tipo: 'cursor', ...p }));
  if (!arrastre) return;

  if (arrastre.tipo === 'trazo') {
    if (arrastre.puntos.length < 600) arrastre.puntos.push(p);
    arrastre.linea.setAttribute('points', arrastre.puntos.map((q) => `${q.x},${q.y}`).join(' '));
    return;
  }
  const x = arrastre.origen.x + p.x - arrastre.inicio.x;
  const y = arrastre.origen.y + p.y - arrastre.inicio.y;
  arrastre.destino = { x, y };
  const nodo = document.getElementById(arrastre.id);
  if (!nodo) return;
  if (nodo.tagName === 'polyline') nodo.setAttribute('transform', `translate(${x} ${y})`);
  else Object.assign(nodo.style, { left: `${x}px`, top: `${y}px` });
});

const soltar = () => {
  const a = arrastre;
  arrastre = null;
  if (a?.tipo === 'trazo' && a.puntos.length > 1) {
    enviarOp({ accion: 'crear', elemento: { id: nuevoId(), tipo: 'trazo', puntos: a.puntos } });
  }
  if (a?.tipo === 'mover' && a.destino) {
    enviarOp({ accion: 'mover', id: a.id, ...a.destino, versionBase: a.versionBase });
  }
};
lienzo.addEventListener('pointerup', soltar);
lienzo.addEventListener('pointercancel', soltar);

document.querySelectorAll('[data-modo]').forEach((boton) => {
  boton.onclick = () => {
    modo = boton.dataset.modo;
    document.querySelectorAll('[data-modo]').forEach((b) => b.classList.toggle('activo', b === boton));
  };
});

$('#nueva').onclick = () => enviarOp({
  accion: 'crear',
  elemento: {
    id: nuevoId(),
    tipo: 'nota',
    x: lienzo.scrollLeft + 40 + Math.round(Math.random() * 200),
    y: lienzo.scrollTop + 40 + Math.round(Math.random() * 150),
    texto: '',
    color: COLORES[Math.floor(Math.random() * COLORES.length)],
  },
});

$('#ingreso').onsubmit = (ev) => {
  ev.preventDefault();
  const codigo = ($('#codigo').value || nuevoId().slice(0, 5)).toUpperCase();
  sesion = { codigo, usuario: $('#usuario').value.trim() };
  if (!sesion.usuario) return avisar('Escribe tu nombre');
  $('#sala').textContent = codigo;
  $('#ingreso').hidden = true;
  $('#app').hidden = false;
  conectar();
};
