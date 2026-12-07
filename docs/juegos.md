# Juegos: reglas y opciones

Resumen de cada juego y de lo que se puede configurar. El manual completo (con buscador) está en la app, botón 📖; el detalle técnico de cada regla está en [CLAUDE.md](../CLAUDE.md), y cada regla está validada por un test en `test/<juego>-rules.test.js`.

| Juego | Jugadores | Bots | Apuesta | Ritmo | Archivos |
|---|---|---|---|---|---|
| Truco | 2, 4 o 6 (1v1, 2v2, 3v3) | sí | sí (ganador cobra 2×) | Rápido / Normal / Animado | `games/truco.js`, `public/js/games/truco.js`, `public/css/games/truco.css` |
| Blackjack | hasta 8 | la banca | sí (por ronda) | — | `blackjack.js`, `public/js/blackjack.js` |
| Ruleta americana | sin tope | la casa | sí (fichas) | — | `roulette.js`, `public/js/shared-roulette.js`, `public/js/roulette.js` |
| Dibuja y adivina | 2 a 12 | no | pozo opcional | — | `drawing.js`, `public/js/drawing.js` |
| Uno | 2 a 10 | sí | sí | Rápido / Normal / Animado | `games/uno.js`, `public/js/games/uno.js` |
| Chinchón | 2 a 4 | sí | sí | — | `games/chinchon.js`, `public/js/games/chinchon.js` |
| Póker Texas Hold'em | 2 a 10 | sí | buy-in = stack | — | `games/poker.js`, `public/js/games/poker.js` |
| La Vida | 2 a 8 | sí | sí | — | `games/vida.js`, `public/js/games/vida.js`, `public/js/games/vida3d.js` |

En todos, el host (el primero en entrar) arma la partida en el lobby; las apuestas se descuentan al empezar (escrow) y se devuelven si el host cancela. Los bots son "la casa": no tienen saldo.

## Truco
1 contra 1, 2 contra 2 o 3 contra 3, a 15 o a 30 puntos, baraja española de 40, sin flor. Truco / retruco / vale cuatro, envido / real envido / falta envido (con subidas), irse al mazo, reiniciar la mano.
- **Ritmo** (lobby, solo host): Rápido es ágil (×0,65: el bot responde en ~1,5 s); Normal (por defecto) multiplica por 2 las esperas de los bots y el reparto; Animado por 3,2. El selector muestra cuánto tardan los bots (Truco ~1,5 / ~3,5 / ~5 s; Uno ~1,3 / ~2,6 / ~4 s). Solo afecta a los bots y al reparto: entre humanos juega cada uno a su ritmo.
- **Envido en mesas de 4 y 6 (los "pies"):** solo cantan envido/real/falta (en su turno y antes de cerrar la 1ª baza) los dos últimos en jugar la mano: con 4, el 3º y 4º desde el mano; con 6, el 5º y 6º (uno de cada equipo). Lo responde (quiero / no quiero / subir) solo el pie del equipo rival; si te cantan truco, solo cantás envido antes de contestar si sos pie. Truco/retruco/vale cuatro no cambian; con 2 jugadores tampoco. La view trae `resp` (asiento que responde) y el cartel dice "responde X".
- **Mano cortada:** después de cada carta, si la baza en juego ya es segura para un equipo (su carta más alta le gana estrictamente a toda carta que todavía no salió en esa mano, sin parda entre equipos) y con ese ganador la mano queda decidida, la mano termina ahí (log "✂️ Mano cortada…") y los que faltaban no juegan. Se decide solo con cartas públicas. Puntos del truco/retruco/vale cuatro como siempre.
- **Punta y hacha** (opcional, solo 4 o 6 jugadores, apagado por defecto; lo elige el host en el lobby con la acción `pyh {key,value}`): manos de duelos 1 contra 1, uno por pareja (2 en 2v2, 3 en 3v3; parejas (0,1),(2,3) y (0,3),(1,4),(2,5)), en secuencia y una mano cada uno; el mano del duelo es el duelista que viene primero desde el mano de la mesa; los demás miran (sin cartas ni opciones). Los puntos se acumulan (`duel.acc` en la view) y recién al terminar el último duelo se aplican según `score`: `sum` (cada equipo suma lo suyo) o `diff` (solo la diferencia al que sumó más); ahí se chequea si alguien ganó. Opciones: `from` 5/6/10 (defecto 5), `when` `any`/`both`, `to` 10/15/20/25 (defecto 25; al empezar se ajusta a ser menor al objetivo: 15→10, 30→15/20/25), `score`. Cumplida la condición las manos alternan duelos / normal (la primera ya es de duelos) mientras el puntaje más alto sea menor que `to`. Frases de voz: "Punta y hacha" y "Duelo N de M". Fuentes y decisión: [decisiones](decisiones.md).
- **Jugar una carta:** tocar y mantener la levanta; soltar sin mover la juega, o arrastrarla hacia arriba, a la mesa. Arrastrarla hacia abajo cancela.
- **Apuesta:** cada humano pone la apuesta; cada humano del equipo ganador cobra el doble (contra bots, 1×).

## Blackjack
Mesa única contra la banca, hasta 8 jugadores. Blackjack paga 3:2, la banca se planta en 17 (también 17 blando), se puede doblar con 2 cartas; sin split ni seguro. 30 s por jugada (si no, se planta); la ronda siguiente arranca sola a los 15 s. Tu mano se ve grande en la barra de abajo para que las cartas se lean con 8 jugadores.

## Ruleta americana (0 y 00)
38 casilleros. Mesa única, ventana de apuestas de 20 s desde la primera ficha, giro de 7,5 s. Pagos (incluyen lo apostado): pleno 36 · caballo 18 · calle/trío 12 · cuadro 9 · línea 6 · **canasta 0-00-1-2-3: 7 (6 a 1)** · docenas y columnas 3 · rojo/negro, par/impar, 1-18/19-36: 2. El 0 y el 00 pierden todas las apuestas externas.
- **Cómo se apuesta:** tocar el centro de un número (también de los ceros) = pleno; el borde entre dos números = caballo; la esquina entre cuatro = cuadro; el borde exterior de una fila de tres = calle, entre dos filas = línea. Con celular chico, mantener apretado un número abre la **lupa** con las 12 posiciones a su alrededor, grandes y tocables. Las fichas de calle, línea y canasta se ven (y se tocan) sobre el borde izquierdo de la mesa.
- **Corona:** botón que pone de una vez las 12 posiciones alrededor de un número, con tantas unidades como números cubre cada una (1, 2, 4, 3 y 6). Un solo Deshacer la saca entera.
- Acciones: apostar, deshacer, limpiar, repetir, doblar.

## Dibuja y adivina
Rondas de 1 a 3 (cada uno dibuja una vez por ronda). El dibujante elige 1 de 3 palabras en 15 s y dibuja 75 s; el resto adivina escribiendo. La palabra solo la conoce el server (a los demás les llega una máscara de guiones con letras que se revelan al 40 % y 70 % del tiempo). Puntos por rapidez; pozo opcional para el de más puntos.

## Uno
Baraja oficial de 108 cartas, 7 por jugador. Se juega color, número o símbolo, o comodín; robar y jugar o pasar; cantar UNO o te cazan (robás 2).
- **Reglas de la casa** (las elige el host en el lobby; por defecto todas apagadas = reglas oficiales):
  - **Apilar +2:** un +2 se responde con otro +2 y el castigo se suma.
  - **Apilar +4:** un +4 se responde con otro +4.
  - **Cruzar +2 y +4:** un +4 sobre un +2 y un +2 sobre un +4.
  - **+4 libre:** el Comodín +4 se juega aunque tengas cartas del color actual.
  - Con castigo pendiente solo valen los +2/+4 permitidos, o "Robar N" para levantar todo y perder el turno. Si se acaba el tiempo, se roba todo.
- **Ritmo:** Rápido / Normal / Animado (espera de los bots y pausa tras cartas especiales).
- 30 s por turno; a la 3ª vez seguida sin jugar lo reemplaza un bot.

## Chinchón
Baraja española de 40, 7 cartas, 2 a 4 jugadores. Escaleras y tercias; se cierra con 5 puntos sueltos o menos (con todo combinado vale −10; Chinchón gana la partida). Se juega hasta 100 puntos. Pegar cartas a las combinaciones del que cortó es automático y óptimo. Botón para ordenar las sueltas por palo o por número.

## Póker Texas Hold'em
No-limit, mesa única de 2 a 10. El saldo es el stack: buy-in de 20 a 100 ciegas grandes (se descuenta y vuelve al levantarse). Ciegas 5/10, 10/20, 25/50 o 50/100. Botes laterales múltiples, all-in, showdown con las 5 mejores cartas de 7. 30 s por acción.

## La Vida
Tablero de 40 casilleros con tema argentino, 2 a 8 jugadores. Dinero de juego aparte del saldo (arranque $1.000 / $1.500 / $2.500), 2 dados (dobles repiten, 3 dobles = preso), comprar al caer (sin subasta), alquiler doble con el barrio completo, construir parejo (hasta 4 casas + 1 edificio), hipotecar, cárcel, cartas de Suerte/Imprevisto, intercambios entre jugadores y límite opcional de rondas. 60 s por turno. La partida se guarda en disco y se restaura al reiniciar.

## Voces
Todos los juegos narran lo importante con frases cortas; el panel 🔊 permite bajarlas o apagarlas por separado de los efectos. Ver [audio-voces-y-chat.md](audio-voces-y-chat.md).

## Ver también
[README](../README.md) · [arquitectura](arquitectura.md) · [CLAUDE.md](../CLAUDE.md)
