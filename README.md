# Mural · SyncBoard

Es un corcho virtual para hacer lluvia de ideas en grupo. Cada quien entra con un código de sala, pega notas, raya con el lápiz y ve en vivo lo que hacen los demás.

Elegimos este formato porque se parece a como organizamos ideas en un trabajo grupal y permite ver fácil los conflictos cuando dos personas tocan la misma nota.

## Integrantes
| Nombre | Parte a cargo |
|---|---|
| Victor | Servidor y túnel |
| Franco | Núcleo funcional y pruebas |
| Marcos | Interfaz y cliente |
## Túnel
Con el servidor encendido, en otra terminal:

    cloudflared tunnel --url http://localhost:3000

Lo que nos pasó:
- PowerShell bloqueaba `npm`, así que usamos Command Prompt.
- Cloudflare respondió con error 429 la primera vez; funcionó al intentarlo más tarde.
- Probamos Pinggy como alternativa, pero el enlace no abrió en la PC por un error de DNS.
## Uso de IA
Usamos Claude (Anthropic). Generó la base del código, las pruebas automatizadas y el borrador de este README, y nos ayudó con los errores del túnel.

Lo que verificamos nosotros: (escriban solo lo que hayan hecho)
Lo que cambiamos nosotros: (colores, nombres, funciones nuevas, etc.)
