// NÚCLEO FUNCIONAL: funciones puras. No usan red, reloj ni almacenamiento.

export const COLORES = ['amarillo', 'rosa', 'verde', 'celeste'];
const MAX_TEXTO = 200;
const MAX_PUNTOS = 600;
const MAX_ELEMENTOS = 500;
const MAX_HISTORIAL = 100;

export const salaVacia = () => ({ version: 0, elementos: {}, historial: [] });

const error = (mensaje) => ({ ok: false, error: mensaje });
const coordenada = (n) => Number.isFinite(n) && n >= -3000 && n <= 3000;
const posicion = (o) => coordenada(o?.x) && coordenada(o?.y);
const textoValido = (t) => typeof t === 'string' && t.length <= MAX_TEXTO;
const idValido = (id) => typeof id === 'string' && /^[a-z0-9-]{4,40}$/i.test(id);

// Un validador/constructor por tipo de elemento
const constructores = {
  nota: (e) =>
    posicion(e) && textoValido(e.texto) && COLORES.includes(e.color)
      ? { id: e.id, tipo: 'nota', x: e.x, y: e.y, texto: e.texto, color: e.color }
      : null,
  trazo: (e) =>
    Array.isArray(e.puntos) && e.puntos.length >= 2 && e.puntos.length <= MAX_PUNTOS &&
    e.puntos.every(posicion)
      ? { id: e.id, tipo: 'trazo', x: 0, y: 0, puntos: e.puntos.map(({ x, y }) => ({ x, y })) }
      : null,
};

const sin = (objeto, clave) =>
  Object.fromEntries(Object.entries(objeto).filter(([k]) => k !== clave));

// Hubo conflicto si el usuario editó sobre una versión vieja que otro ya cambió
const detectarConflicto = (actual, op, usuario) =>
  op.versionBase < actual.version && actual.autor !== usuario ? actual.autor : null;

// Registra la operación aceptada y sube la versión de la sala
const confirmar = (sala, elementos, cambio, { usuario, fecha }, accion) => {
  const version = sala.version + 1;
  const registro = { version, usuario, fecha, accion, ...(cambio.conflictoCon && { conflictoCon: cambio.conflictoCon }) };
  return {
    ok: true,
    sala: { version, elementos, historial: [...sala.historial, registro].slice(-MAX_HISTORIAL) },
    evento: { ...cambio, version, registro },
  };
};

const guardar = (sala, elemento, meta, accion, conflictoCon = null) => {
  const nuevo = { ...elemento, version: sala.version + 1, autor: meta.usuario };
  return confirmar(
    sala,
    { ...sala.elementos, [nuevo.id]: nuevo },
    { elemento: nuevo, conflictoCon },
    meta,
    accion,
  );
};

// Función de orden superior: agrega "el elemento debe existir" a una operación
const sobreExistente = (operacion) => (sala, op, meta) => {
  const actual = Object.hasOwn(sala.elementos, op.id) ? sala.elementos[op.id] : null;
  return actual
    ? operacion(sala, op, meta, actual, detectarConflicto(actual, op, meta.usuario))
    : error('El elemento ya no existe (alguien lo eliminó)');
};

const operaciones = {
  crear: (sala, { elemento }, meta) => {
    if (!idValido(elemento?.id) || !Object.hasOwn(constructores, elemento.tipo)) return error('Elemento inválido');
    if (Object.hasOwn(sala.elementos, elemento.id)) return error('Ese id ya existe');
    if (Object.keys(sala.elementos).length >= MAX_ELEMENTOS) return error('La sala está llena');
    const nuevo = constructores[elemento.tipo](elemento);
    return nuevo ? guardar(sala, nuevo, meta, `creó ${nuevo.tipo}`) : error('Datos del elemento inválidos');
  },
  mover: sobreExistente((sala, op, meta, actual, conflicto) =>
    posicion(op)
      ? guardar(sala, { ...actual, x: op.x, y: op.y }, meta, `movió ${actual.tipo}`, conflicto)
      : error('Posición inválida')),
  editar: sobreExistente((sala, op, meta, actual, conflicto) =>
    actual.tipo === 'nota' && textoValido(op.texto)
      ? guardar(sala, { ...actual, texto: op.texto }, meta, 'editó nota', conflicto)
      : error('Texto inválido')),
  eliminar: sobreExistente((sala, op, meta, actual, conflicto) =>
    confirmar(
      sala,
      sin(sala.elementos, op.id),
      { eliminado: op.id, conflictoCon: conflicto },
      meta,
      `eliminó ${actual.tipo}`,
    )),
};

// (estado, operación, contexto) -> nuevo estado o error explícito
export const aplicar = (sala, op, meta) =>
  Object.hasOwn(operaciones, op?.accion)
    ? operaciones[op.accion](sala, op, meta)
    : error('Operación desconocida');
