// PIPELINE REACTIVO: un flujo de mensajes con varios consumidores.
import { Subject } from 'rxjs';
import { filter, map, scan, share, groupBy, mergeMap, throttleTime, debounceTime, catchError } from 'rxjs/operators';
import { aplicar, salaVacia } from '../core/sala.js';

const esOperacion = ({ mensaje }) => mensaje?.tipo === 'op';
const esCursor = ({ mensaje }) =>
  mensaje?.tipo === 'cursor' && Number.isFinite(mensaje.x) && Number.isFinite(mensaje.y);

export const crearPipeline = ({ enviar, difundir, reloj }) => {
  const entrada$ = new Subject();
  const salas = new Map();
  const estadoDe = (codigo) => salas.get(codigo) ?? salaVacia();

  // Si algo falla, se registra y el flujo se vuelve a suscribir
  const recuperar = catchError((e, flujo$) => {
    console.error('Error en el pipeline:', e);
    return flujo$;
  });

  // Operaciones de edición: NUNCA se limitan ni se descartan
  const resultados$ = entrada$.pipe(
    filter(esOperacion),
    map(({ socket, cliente, mensaje }) => {
      const resultado = aplicar(estadoDe(cliente.sala), mensaje.op, {
        usuario: cliente.usuario,
        fecha: reloj(),
      });
      if (resultado.ok) salas.set(cliente.sala, resultado.sala);
      return { socket, sala: cliente.sala, opId: mensaje.opId, resultado };
    }),
    recuperar,
    share(),
  );

  // Consumidor 1: sincronización
  const sincronizacion = resultados$.subscribe(({ socket, sala, opId, resultado }) => {
    if (!resultado.ok) {
      return enviar(socket, { tipo: 'rechazo', opId, mensaje: resultado.error, estado: estadoDe(sala) });
    }
    difundir(sala, { tipo: 'cambio', ...resultado.evento });
    enviar(socket, { tipo: 'ack', opId });
  });

  // Consumidor 2: métricas acumuladas por sala
  const metricas = resultados$.pipe(
    scan((acumulado, { sala, resultado }) => {
      const previo = acumulado.porSala[sala] ?? { aceptadas: 0, rechazadas: 0, conflictos: 0 };
      const nuevo = {
        aceptadas: previo.aceptadas + (resultado.ok ? 1 : 0),
        rechazadas: previo.rechazadas + (resultado.ok ? 0 : 1),
        conflictos: previo.conflictos + (resultado.evento?.conflictoCon ? 1 : 0),
      };
      return { sala, porSala: { ...acumulado.porSala, [sala]: nuevo } };
    }, { sala: null, porSala: {} }),
  ).subscribe(({ sala, porSala }) => difundir(sala, { tipo: 'metricas', ...porSala[sala] }));

  // Cursores: se limita la ráfaga POR USUARIO
  const cursores = entrada$.pipe(
    filter(esCursor),
    groupBy(({ cliente }) => cliente.id, {
      // el grupo se libera si el usuario deja de moverse
      duration: (grupo$) => grupo$.pipe(debounceTime(30000)),
    }),
    mergeMap((usuario$) => usuario$.pipe(throttleTime(50, undefined, { leading: true, trailing: true }))),
    recuperar,
  ).subscribe(({ socket, cliente, mensaje }) =>
    difundir(cliente.sala, { tipo: 'cursor', id: cliente.id, usuario: cliente.usuario, x: mensaje.x, y: mensaje.y }, socket));

  return {
    publicar: (evento) => entrada$.next(evento),
    estadoDe,
    cerrar: () => [sincronizacion, metricas, cursores].forEach((s) => s.unsubscribe()),
  };
};
