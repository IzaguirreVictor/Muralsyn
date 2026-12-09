// PERIFERIA IMPERATIVA: HTTP, WebSocket, reloj y suscripciones.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { crearPipeline } from './pipeline.js';

const PUERTO = process.env.PORT ?? 3000;

const ARCHIVOS = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/estilos.css': ['estilos.css', 'text/css'],
};

// Interfaz y WebSocket salen del mismo origen: basta un solo túnel
const http = createServer(async (req, res) => {
  const ruta = req.url.split('?')[0];
  if (!Object.hasOwn(ARCHIVOS, ruta)) return res.writeHead(404).end('No encontrado');
  const [archivo, tipo] = ARCHIVOS[ruta];
  try {
    const contenido = await readFile(new URL(`../public/${archivo}`, import.meta.url));
    res.writeHead(200, { 'Content-Type': `${tipo}; charset=utf-8` }).end(contenido);
  } catch {
    res.writeHead(500).end('Error al leer el archivo');
  }
});

const wss = new WebSocketServer({ server: http, maxPayload: 64 * 1024 });
const clientes = new Map(); // socket -> { id, sala, usuario }

const enviar = (socket, mensaje) => {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(mensaje));
};

const difundir = (sala, mensaje, excepto) =>
  [...clientes]
    .filter(([socket, c]) => c.sala === sala && socket !== excepto)
    .forEach(([socket]) => enviar(socket, mensaje));

const usuariosDe = (sala) =>
  [...clientes.values()].filter((c) => c.sala === sala).map(({ id, usuario }) => ({ id, usuario }));

const pipeline = crearPipeline({ enviar, difundir, reloj: () => new Date().toISOString() });

const unirse = (socket, { codigo, usuario }) => {
  const sala = String(codigo ?? '').trim().toUpperCase();
  const nombre = String(usuario ?? '').trim();
  if (!/^[A-Z0-9]{4,8}$/.test(sala) || nombre.length < 1 || nombre.length > 20) {
    return enviar(socket, { tipo: 'error', mensaje: 'Código (4 a 8 letras o números) o nombre inválido' });
  }
  const cliente = { id: randomUUID().slice(0, 8), sala, usuario: nombre };
  clientes.set(socket, cliente);
  enviar(socket, { tipo: 'estado', yo: cliente.id, estado: pipeline.estadoDe(sala) });
  difundir(sala, { tipo: 'presencia', usuarios: usuariosDe(sala) });
};

const salir = (socket) => {
  const cliente = clientes.get(socket);
  if (!cliente) return;
  clientes.delete(socket);
  difundir(cliente.sala, { tipo: 'presencia', usuarios: usuariosDe(cliente.sala) });
};

wss.on('connection', (socket) => {
  socket.vivo = true;
  socket.on('pong', () => { socket.vivo = true; });

  socket.on('message', (datos) => {
    let mensaje;
    try {
      mensaje = JSON.parse(datos);
    } catch {
      return enviar(socket, { tipo: 'error', mensaje: 'El mensaje no es JSON válido' });
    }
    if (mensaje?.tipo === 'unirse') {
      salir(socket);
      return unirse(socket, mensaje);
    }
    const cliente = clientes.get(socket);
    if (!cliente) return enviar(socket, { tipo: 'error', mensaje: 'Primero ingresa a una sala' });
    pipeline.publicar({ socket, cliente, mensaje });
  });

  socket.on('close', () => salir(socket));
  socket.on('error', (e) => console.error('Error de socket:', e.message));
});

// Heartbeat: cierra conexiones que dejaron de responder
const latido = setInterval(() => {
  wss.clients.forEach((socket) => {
    if (!socket.vivo) return socket.terminate();
    socket.vivo = false;
    socket.ping();
  });
}, 15000);

process.on('SIGINT', () => {
  clearInterval(latido);
  pipeline.cerrar();
  process.exit(0);
});

http.listen(PUERTO, () => console.log(`Mural listo en http://localhost:${PUERTO}`));
