# Diseño de videojuego: Plataformas 2D competitivo (ninjas y sushi)

## 1. Concepto

- Juego de plataformas 2D competitivo.
- Entre 2 y 4 jugadores por partida.
- Escenario compartido más grande que la pantalla, con cámara desplazable.
- Ambientación japonesa original, con ninjas, templos, bosques de bambú y otros escenarios.

## 2. Personajes

- Cuatro ninjas originales, diferenciados por colores y apariencia.
- Se asignan aleatoriamente al comenzar cada partida.
- Cada ninja tiene una habilidad pasiva:
  - Azul: mayor velocidad.
  - Rojo: mayor altura de salto.
  - Verde: mayor resistencia a los empujones.
  - Morado: recuperación más rápida tras recibir un golpe.

## 3. Coleccionables

- Piezas de sushi repartidas por el escenario.
- Todas tienen el mismo valor.
- El jugador pierde una pieza de sushi al recibir daño.
- La pieza perdida queda disponible para que otros jugadores puedan recogerla.

## 4. Sistema de combate

- Los jugadores pueden saltar sobre otros, empujarlos y obstaculizarlos.
- Existen proyectiles de fuego y hielo.
- El fuego aturde momentáneamente al rival.
- El hielo congela temporalmente al rival.
- Tras recibir daño, el jugador disfruta de unos instantes de invulnerabilidad para evitar impactos consecutivos.

## 5. Potenciadores

- Fuego: permite lanzar proyectiles de fuego.
- Hielo: permite lanzar proyectiles de hielo.
- Protección: bloquea completamente un ataque.
- Inmunidad: evita los efectos negativos durante 10 segundos.
- Funcionan como objetos recogibles y utilizables durante la partida, no como habilidades permanentes.

## 6. Modalidades de victoria

- Carrera: gana quien alcance primero una cantidad determinada de sushi.
- Contrarreloj: al finalizar el tiempo, gana quien tenga más sushi.

## 7. Multijugador

- Salas privadas mediante código.
- Partidas públicas con búsqueda automática.
- Máximo de cuatro jugadores.
- Todos los jugadores deben compartir el mismo estado de partida.

## 8. Requisitos técnicos generales

- Juego accesible desde distintos ordenadores mediante Internet.
- Un servidor debe gestionar el estado de las partidas y determinar al ganador.
- Comunicación en tiempo real entre clientes y servidor.

## 9. Identidad original

El videojuego debe tener personajes, nombres, escenarios, gráficos, sonidos y recursos propios. Puede inspirarse en las mecánicas generales de los plataformas competitivos clásicos, pero no debe utilizar recursos protegidos de Nintendo ni copiar sus personajes o diseños.

## Decisiones pendientes y cuestiones a investigar

- Nombre definitivo del videojuego.
- Nombres propios de los cuatro ninjas y de los escenarios.
- Cantidad exacta de sushi necesaria para ganar en la modalidad Carrera.
- Duración exacta de la partida en la modalidad Contrarreloj.
- Duración exacta de los instantes de invulnerabilidad tras recibir daño.
- Duración exacta del aturdimiento por fuego y de la congelación por hielo.
- Alcance, velocidad y cadencia de los proyectiles de fuego y hielo.
- Cantidad de usos de cada potenciador y si se consumen al usarlos.
- Si un jugador puede llevar varios potenciadores a la vez o solo uno.
- Tamaño exacto del escenario y número de cámaras/viewport.
- Mecánica de recogida y reaparición de las piezas de sushi perdidas.
- Criterio de desempate en la modalidad Contrarreloj.
- Tecnologías, motor y lenguaje a utilizar para cliente y servidor.
- Arquitectura de red y protocolo de comunicación en tiempo real.
- Hosting e infraestructura del servidor.
- Diseño de cuentas de usuario, autenticación y persistencia de datos.
- Matchmaking y gestión de salas privadas por código.
- Plataformas objetivo (navegador, escritorio, etc.).
- Estilo de sonido y música, y derechos sobre los recursos.
- Balanceo y pruebas de juego entre habilidades pasivas.
- Accesibilidad y opciones de configuración.
- Localización a otros idiomas.
- Plan de desarrollo, alcance del primer prototipo y criterios de lanzamiento.
