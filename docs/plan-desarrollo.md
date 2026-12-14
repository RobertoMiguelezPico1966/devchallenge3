# Plan de desarrollo por fases

## Tecnologías base (propuestas)

- Cliente: Phaser 4 + TypeScript + Vite.
- Servidor: Node.js + Colyseus 0.18.
- Comunicación: WebSocket (Colyseus) con sincronización de estado en tiempo real.
- Alcance: actividad académica, priorizando una versión jugable cuanto antes.

## Principios del plan

- Desarrollo incremental: cada fase debe dejar algo que se pueda ejecutar y probar.
- No implementar todas las mecánicas a la vez; primero movimiento y sincronización, después combate y coleccionables.
- Mantener un servidor autoritativo: el cliente muestra y envía inputs; el servidor decide el estado y el ganador.
- Usar assets provisionales (placeholder) hasta tener arte final propio.
- Probar manualmente al final de cada fase con al menos 2 clientes (pestañas o equipos).
- Si falta tiempo, posponer pulido (animaciones, sonido, partículas, predicción avanzada) pero no eliminar mecánicas acordadas.

## MVP recomendado (versión funcional mínima)

Una partida multijugador (2–4 jugadores) en un escenario compartido con plataformas, movimiento y salto sincronizados, recogida de sushi y una modalidad de victoria (Carrera). Este MVP puede alcanzarse aproximadamente al final de la Fase 6 o 9, según el ritmo.

---

## Fase 1 — Preparación del entorno y estructura del proyecto

**Objetivo:** dejar listo el esqueleto del proyecto (cliente y servidor) con herramientas de desarrollo funcionando.

**Tareas principales:**
- Crear la estructura de carpetas: `client/`, `server/` y `shared/`.
- Inicializar el cliente con Vite + TypeScript + Phaser 4.
- Inicializar el servidor con Node.js + Colyseus (plantilla mínima o `realtime-action`).
- Configurar scripts de desarrollo para arrancar cliente y servidor.
- Configurar TypeScript (tipos compartidos en `shared/`).
- Crear un estado mínimo de Colyseus (mapa de jugadores) y una escena Phaser vacía.
- Preparar control de versiones (Git) y un README básico.

**Al terminar debería funcionar:**
- Cliente web accesible en navegador con un canvas vacío.
- Servidor Colyseus escuchando en `localhost:2567`.
- Conexión de prueba cliente–servidor (join a una sala).

**Dependencias:** ninguna.

**Verificación:**
- Arrancar ambos servidores y confirmar conexión en consola.
- Abrir el panel de monitor de Colyseus (`/colyseus`) y ver la sala.

**Dificultades:**
- Compatibilidad de versiones (Phaser 4, Colyseus 0.18, Vite).
- Configuración de TypeScript compartido entre cliente y servidor.

**Si falta tiempo:** posponer linting, tests automatizados y configuración avanzada de Vite.

---

## Fase 2 — Prototipo básico: escenario, personaje, movimiento y salto

**Objetivo:** tener un personaje controlable en un escenario, todavía en un solo cliente (sin red).

**Tareas principales:**
- Crear un escenario provisional con plataformas (tilemap o rectángulos).
- Añadir un sprite provisional del ninja.
- Implementar movimiento horizontal con teclado.
- Implementar salto (botón) y animación básica.
- Definir una cámara que siga al personaje.

**Al terminar debería funcionar:**
- El personaje se mueve y salta sobre un escenario estático.
- La cámara sigue al personaje.

**Dependencias:** Fase 1.

**Verificación:**
- Prueba manual: moverse, saltar, no salirse del escenario.

**Dificultades:**
- Ajuste de velocidad y altura de salto.
- Manejo de input (teclado).

**Si falta tiempo:** posponer animaciones detalladas y sonido; usar rectángulos de color.

---

## Fase 3 — Física, gravedad y colisiones con el escenario

**Objetivo:** convertir el prototipo en un plataformas jugable con física.

**Tareas principales:**
- Activar física arcade de Phaser.
- Añadir gravedad.
- Implementar colisiones con plataformas y suelo.
- Definir límites del mundo y cámara con bounds.
- Ajustar parámetros de salto y caída.

**Al terminar debería funcionar:**
- El personaje cae, salta y aterriza sobre plataformas sin atravesarlas.
- La cámara no muestra fuera del escenario.

**Dependencias:** Fase 2.

**Verificación:**
- Pruebas de saltos entre plataformas a distintas alturas.
- Comprobar que no hay caídas a través del suelo.

**Dificultades:**
- Tuning de física (gravedad, velocidad, coyote time).
- Colisiones con tilemaps.

**Si falta tiempo:** posponer mecánicas avanzadas de movimiento (doble salto, deslizamiento).

---

## Fase 4 — Servidor Colyseus y conexión de varios jugadores

**Objetivo:** conectar varios clientes a una sala y sincronizar la presencia de jugadores.

**Tareas principales:**
- Definir el esquema de estado del servidor (jugadores con posición, etc.).
- Implementar `onJoin`/`onLeave` en la sala.
- En el cliente, unirse a la sala y renderizar jugadores remotos.
- Enviar input del jugador al servidor (mensajes o input buffer).
- Actualizar posiciones en el cliente a partir del estado sincronizado.
- Configurar `maxClients = 4`.

**Al terminar debería funcionar:**
- Dos o más navegadores se conectan a la misma sala.
- Cada cliente ve a los demás jugadores.
- El movimiento de un jugador se refleja en los otros (aunque sea con latencia).

**Dependencias:** Fase 1 y Fase 3 (cliente con física básica).

**Verificación:**
- Abrir 2–4 pestañas y mover jugadores.
- Comprobar en el monitor de Colyseus las conexiones.

**Dificultades:**
- Diseño del esquema de estado.
- Sincronización de posición sin predicción (puede verse con lag).
- Gestión de desconexiones.

**Si falta tiempo:** posponer predicción de cliente; mantener sincronización por estado.

---

## Fase 5 — Sincronización de movimientos y cámara compartida

**Objetivo:** mejorar la sincronización y manejar un escenario compartido más grande que la pantalla.

**Tareas principales:**
- Aumentar el tamaño del escenario (scroll horizontal/vertical).
- Implementar una cámara compartida que encuadre a los jugadores (por ejemplo, siguiendo el grupo o el área de acción).
- Ajustar frecuencia de actualización (tick del servidor).
- Suavizar el movimiento remoto (interpolación) en el cliente.
- (Opcional) introducir tick fijo en el servidor con `setFixedTimestep`.

**Al terminar debería funcionar:**
- Varios jugadores se mueven en un escenario grande con cámara desplazable.
- El movimiento se sincroniza de forma aceptable.

**Dependencias:** Fase 4.

**Verificación:**
- Prueba con 2–4 jugadores moviéndose por el escenario.
- Comprobar que la cámara no se sale de los límites y muestra a los jugadores.

**Dificultades:**
- Decidir el comportamiento exacto de la cámara compartida.
- Balance entre suavidad y latencia.

**Si falta tiempo:** posponer interpolación avanzada y tick fijo; usar actualización simple.

---

## Fase 6 — Salas privadas mediante código y partidas públicas

**Objetivo:** permitir crear/unirse a salas privadas por código y partidas públicas con búsqueda automática.

**Tareas principales:**
- Implementar creación de sala privada y generación de código.
- Implementar unión por código (`joinById`).
- Implementar partida pública (`joinOrCreate`).
- Añadir UI para crear/unirse (menú simple).
- Configurar propiedades de sala (`private`, `unlisted`, `maxClients`).
- Manejar sala llena y códigos inválidos.

**Al terminar debería funcionar:**
- Un jugador crea una sala privada y comparte el código.
- Otros se unen con ese código.
- La búsqueda automática entra a una partida pública.

**Dependencias:** Fase 4.

**Verificación:**
- Probar flujo completo: crear → compartir código → unirse.
- Probar quick play público con 2+ clientes.

**Dificultades:**
- Validación de códigos y expiración.
- Limpieza de salas vacías.

**Si falta tiempo:** posponer matchmaking avanzado (colas, filtros); mantener `joinOrCreate`.

---

## Fase 7 — Mecánicas competitivas: empujones, saltos sobre rivales y pérdida de sushi

**Objetivo:** introducir interacción competitiva entre jugadores.

**Tareas principales:**
- Implementar colisiones entre jugadores (empuje).
- Implementar pisotón (saltar sobre otro jugador causa daño).
- Añadir invulnerabilidad temporal tras recibir daño.
- Asignar aleatoriamente uno de los cuatro ninjas al iniciar la partida.
- Implementar habilidades pasivas por color (velocidad, salto, resistencia a empujones, recuperación).
- Al recibir daño, el jugador pierde una pieza de sushi (si tiene).

**Al terminar debería funcionar:**
- Los jugadores pueden empujarse y pisotearse.
- El daño reduce sushi y activa invulnerabilidad.
- Cada ninja se comporta según su pasiva.

**Dependencias:** Fase 3, 4 y 5.

**Verificación:**
- Pruebas de empujones y pisotones con 2+ jugadores.
- Confirmar que la invulnerabilidad evita daño consecutivo.

**Dificultades:**
- Resolución de colisiones justa.
- Balanceo de habilidades pasivas.
- Sincronización de efectos de daño.

**Si falta tiempo:** posponer invulnerabilidad avanzada o habilidades pasivas no críticas; mantener empuje y pérdida de sushi.

---

## Fase 8 — Coleccionables y potenciadores

**Objetivo:** añadir sushi y potenciadores al escenario.

**Tareas principales:**
- Colocar piezas de sushi en el escenario.
- Implementar recogida de sushi (sumar al contador).
- Implementar que la pieza perdida al recibir daño quede disponible para otros.
- Añadir potenciadores: Fuego, Hielo, Protección, Inmunidad (10 s).
- Implementar proyectiles de fuego y hielo con efectos (aturdir/congelar).
- Gestionar recogida y uso de potenciadores (no permanentes).

**Al terminar debería funcionar:**
- Los jugadores recogen sushi y aumentan su contador.
- Al recibir daño, sueltan sushi recogible.
- Los potenciadores se recogen y usan; los proyectiles aturden/congelan.

**Dependencias:** Fase 7.

**Verificación:**
- Pruebas de recogida y pérdida de sushi.
- Probar cada potenciador y proyectil.

**Dificultades:**
- Complejidad del estado (sushi, potenciadores, proyectiles).
- Temporizadores y efectos temporales sincronizados.
- Reaparición de objetos.

**Si falta tiempo:** posponer Inmunidad/Protección y proyectiles de hielo; mantener sushi + Fuego.

---

## Fase 9 — Modos de victoria: carrera y contrarreloj

**Objetivo:** implementar las condiciones de victoria y el fin de partida.

**Tareas principales:**
- Definir cantidad objetivo de sushi para Carrera.
- Implementar detección de victoria en Carrera (primer jugador en alcanzar el objetivo).
- Implementar temporizador para Contrarreloj.
- Al finalizar el tiempo, determinar ganador por mayor cantidad de sushi.
- Gestionar empates (criterio a definir).
- Desactivar inputs al finalizar y mostrar resultado.

**Al terminar debería funcionar:**
- Una partida termina automáticamente y se muestra el ganador.
- Ambas modalidades son seleccionables.

**Dependencias:** Fase 8.

**Verificación:**
- Jugar partidas completas en ambas modalidades.
- Comprobar que el servidor determina al ganador.

**Dificultades:**
- Sincronización del temporizador.
- Condiciones de borde (desconexión durante el final).

**Si falta tiempo:** posponer Contrarreloj; mantener Carrera como modalidad principal.

---

## Fase 10 — Interfaz, menús, selección de personajes y resultados

**Objetivo:** completar la experiencia de usuario.

**Tareas principales:**
- Menú principal (jugar, crear sala, unirse).
- Pantalla de espera/sala de espera (lobby).
- HUD en partida (sushi, tiempo, estado de potenciador).
- Pantalla de resultados (ganador, estadísticas básicas).
- Asignación aleatoria de ninja visible para cada jugador.
- Mensajes de estado (desconectado, reconectando).

**Al terminar debería funcionar:**
- Flujo completo: menú → sala → partida → resultados → volver a jugar.

**Dependencias:** Fase 9.

**Verificación:**
- Recorrido completo por todas las pantallas.
- Prueba con varios jugadores.

**Dificultades:**
- Gestión de UI en Phaser.
- Sincronización de estados de partida (lobby/juego/fin).

**Si falta tiempo:** posponer estadísticas detalladas y personalización visual; mantener HUD mínimo.

---

## Fase 11 — Pruebas multijugador desde distintos ordenadores

**Objetivo:** validar el juego en condiciones reales de red.

**Tareas principales:**
- Probar con jugadores en distintos ordenadores/redes.
- Medir latencia y ajustar tick/frecuencia.
- Probar reconexión (desconexión temporal, recarga de página).
- Detectar y corregir desincronizaciones.
- Pruebas de estrés (4 jugadores, acciones simultáneas).

**Al terminar debería funcionar:**
- Partidas estables con 2–4 jugadores remotos.
- Reconexión básica funcionando.

**Dependencias:** Fase 10.

**Verificación:**
- Sesiones de prueba con usuarios reales.
- Registro de incidencias y correcciones.

**Dificultades:**
- Condiciones de red variables (NAT, latencia).
- Bugs de sincronización difíciles de reproducir.

**Si falta tiempo:** posponer reconexión avanzada y pruebas de estrés exhaustivas.

---

## Fase 12 — Despliegue del cliente y servidor en Internet

**Objetivo:** publicar el juego para que sea accesible desde Internet.

**Tareas principales:**
- Compilar cliente (build de producción) y servidor (TypeScript → JS).
- Configurar variables de entorno (URL del servidor, NODE_ENV).
- Desplegar el servidor (Render, Fly.io u Oracle Cloud) con HTTPS/WSS.
- Desplegar el cliente (hosting estático).
- Configurar proxy inverso y certificados SSL.
- Añadir health check y monitoreo básico.
- Documentar cómo arrancar y desplegar.

**Al terminar debería funcionar:**
- El juego es accesible por URL pública y jugable desde distintos ordenadores.

**Dependencias:** Fase 11.

**Verificación:**
- Partida completa entre jugadores en distintas redes usando la URL pública.
- Comprobar que no hay errores de consola ni desconexiones inesperadas.

**Dificultades:**
- Sleep/cold starts en planes gratuitos.
- Configuración de HTTPS/WSS y CORS.
- Costes de ancho de banda.

**Si falta tiempo:** posponer escalado horizontal y optimizaciones avanzadas; mantener un único proceso.

---

## Resumen de fases

1. Preparación del entorno y estructura.
2. Prototipo básico (movimiento y salto).
3. Física y colisiones.
4. Servidor Colyseus y varios jugadores.
5. Sincronización y cámara compartida.
6. Salas privadas y públicas.
7. Mecánicas competitivas.
8. Coleccionables y potenciadores.
9. Modos de victoria.
10. Interfaz y resultados.
11. Pruebas multijugador remotas.
12. Despliegue en Internet.

> Nota: No se ha instalado ni creado nada ni se ha programado. Este documento es un plan para guiar el desarrollo.
