import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aplicar, salaVacia } from '../core/sala.js';

const ana = { usuario: 'Ana', fecha: '2026-01-01T00:00:00Z' };
const luis = { usuario: 'Luis', fecha: '2026-01-01T00:00:05Z' };
const nota = { id: 'nota-1', tipo: 'nota', x: 10, y: 20, texto: 'hola', color: 'rosa' };
const conNota = () => aplicar(salaVacia(), { accion: 'crear', elemento: nota }, ana).sala;

test('crear agrega el elemento, sube la versión y registra autor y fecha', () => {
  const sala = conNota();
  assert.equal(sala.version, 1);
  assert.equal(sala.elementos['nota-1'].autor, 'Ana');
  assert.deepEqual(sala.historial[0], { version: 1, usuario: 'Ana', fecha: ana.fecha, accion: 'creó nota' });
});

test('las operaciones no mutan el estado anterior', () => {
  const antes = conNota();
  const copia = structuredClone(antes);
  aplicar(antes, { accion: 'mover', id: 'nota-1', x: 99, y: 99, versionBase: 1 }, luis);
  aplicar(antes, { accion: 'eliminar', id: 'nota-1', versionBase: 1 }, luis);
  assert.deepEqual(antes, copia);
});

test('mover, editar y eliminar funcionan', () => {
  const movida = aplicar(conNota(), { accion: 'mover', id: 'nota-1', x: 5, y: 6, versionBase: 1 }, ana).sala;
  assert.equal(movida.elementos['nota-1'].x, 5);
  const editada = aplicar(movida, { accion: 'editar', id: 'nota-1', texto: 'chao', versionBase: 2 }, ana).sala;
  assert.equal(editada.elementos['nota-1'].texto, 'chao');
  const borrada = aplicar(editada, { accion: 'eliminar', id: 'nota-1', versionBase: 3 }, ana).sala;
  assert.deepEqual(borrada.elementos, {});
});

test('conflicto: gana la última operación aceptada y se informa', () => {
  const primera = aplicar(conNota(), { accion: 'editar', id: 'nota-1', texto: 'de Ana', versionBase: 1 }, ana).sala;
  const segunda = aplicar(primera, { accion: 'editar', id: 'nota-1', texto: 'de Luis', versionBase: 1 }, luis);
  assert.equal(segunda.sala.elementos['nota-1'].texto, 'de Luis');
  assert.equal(segunda.evento.conflictoCon, 'Ana');
});

test('editar algo ya eliminado devuelve un error', () => {
  const sin = aplicar(conNota(), { accion: 'eliminar', id: 'nota-1', versionBase: 1 }, ana).sala;
  const r = aplicar(sin, { accion: 'mover', id: 'nota-1', x: 1, y: 1, versionBase: 1 }, luis);
  assert.equal(r.ok, false);
  assert.match(r.error, /ya no existe/);
});

test('rechaza datos inválidos', () => {
  const invalidas = [
    null,
    { accion: 'toString' },
    { accion: 'crear', elemento: { ...nota, color: 'negro' } },
    { accion: 'crear', elemento: { ...nota, x: 'a' } },
    { accion: 'crear', elemento: { ...nota, tipo: 'constructor' } },
    { accion: 'mover', id: '__proto__', x: 1, y: 1 },
  ];
  invalidas.forEach((op) => assert.equal(aplicar(salaVacia(), op, ana).ok, false));
});
