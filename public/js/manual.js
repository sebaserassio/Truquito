// Manual de reglas con buscador. Se abre como panel encima de la pantalla actual (no corta la partida).
// IMPORTANTE: si se cambia una regla en el server, hay que actualizarla aca.
// Cada seccion: h (titulo), p (parrafos), ok (se puede), no (no se puede), tbl (filas [col1, col2]).
const MANUAL = {
  general: {
    ic: '🪙', t: 'Cuenta y saldo', s: [
      { h: 'Cómo funciona', p: [
        'Entrás con usuario y PIN. Si el usuario no existe, se crea con saldo inicial (1.000 🪙 salvo que quien aloja el server lo cambie).',
        'El saldo es 100% ficticio: no se compra, no se retira y no tiene valor real. Es solo para divertirse entre amigos.',
        'El primer usuario que se registra en el server es admin.'] },
      { h: 'Cómo se cobran las apuestas', p: [
        'Lo que apostás se descuenta en el momento (queda "en juego") y se paga cuando termina la ronda o la partida.',
        'Si una ronda o partida se cancela (por ejemplo el host termina el truco a medias), te devuelven lo apostado.',
        'Todo movimiento queda registrado en un libro de cuentas que ve el admin.'] },
      { h: 'Ranking', p: ['En el inicio ves el top 10 de saldos. Se actualiza solo.'] },
      { h: 'Panel admin', p: ['Solo lo ve el admin: suma, resta o fija el saldo de cualquiera, cambia PINs, nombra o quita admins, descarga un backup de los datos y ve los últimos movimientos.'] },
      { h: 'Se puede', ok: [
        'Apostar hasta el saldo que tengas.',
        'Entrar con tu usuario desde otro celular.',
        'Pedirle al admin que te cargue saldo si te quedás sin fichas.',
        'Subir, bajar o silenciar por separado el volumen general, los efectos y las voces con el botón 🔊 (se acuerda de tu elección).',
        'Abrir este manual (📖) en cualquier momento, incluso en plena partida.'] },
      { h: 'No se puede', no: [
        'Apostar más de lo que tenés: el saldo nunca queda negativo.',
        'Pasarle saldo a otro jugador.',
        'Cambiar tu propio PIN (lo hace el admin) ni tu nombre de usuario (no se puede cambiar).',
        'Retirar una apuesta cuando la ronda ya se cerró.',
        'Jugar dos partidas de truco a la vez (una sala por server).'] },
    ] },

  truco: {
    ic: '🃏', t: 'Truco', s: [
      { h: 'Objetivo', p: [
        'Llegar primero a 15 o 30 puntos (lo elige el host al empezar). Se juega 1 contra 1, 2 contra 2 o 3 contra 3. Los equipos tienen que ser parejos; los bots (🤖) pueden completar equipos.',
        'Baraja española de 40 cartas (sin 8, 9 ni comodines). Cada jugador recibe 3 cartas. No se juega con flor.'] },
      { h: 'Cómo se juega una mano', p: [
        'Cada mano tiene hasta 3 bazas. En cada baza cada jugador tira una carta y gana la más alta; quien la gana empieza la siguiente. Gana la mano el equipo que gane 2 bazas.',
        'El "mano" es quien juega primero; va rotando en cada mano.',
        'Parda (empate de cartas en una baza): si la primera es parda, gana quien gane la segunda; si la segunda también es parda, decide la tercera; si todas son pardas, gana el equipo del mano. Si ganaste la primera y la segunda es parda, ganás la mano. Si cada equipo ganó una baza y la tercera es parda, gana quien ganó la primera.'] },
      { h: 'Valor de las cartas (de mayor a menor)', tbl: [
        ['1º', 'Ancho de espada (1 de espada)'], ['2º', 'Ancho de basto (1 de basto)'], ['3º', '7 de espada'], ['4º', '7 de oro'],
        ['5º', 'Todos los 3'], ['6º', 'Todos los 2'], ['7º', '1 de oro y 1 de copa (los "falsos")'], ['8º', 'Todos los 12'],
        ['9º', 'Todos los 11'], ['10º', 'Todos los 10'], ['11º', '7 de copa y 7 de basto'], ['12º', 'Todos los 6'], ['13º', 'Todos los 5'], ['14º', 'Todos los 4']] },
      { h: 'Truco, Retruco y Vale cuatro', p: [
        'Truco vale 2 puntos, Retruco 3 y Vale cuatro 4. Sin canto, la mano vale 1.',
        'Quien recibe el canto puede: Quiero (se juega por esos puntos), No quiero (el que cantó suma el valor anterior: 1 por un Truco, 2 por un Retruco, 3 por un Vale cuatro) o subir al canto siguiente.',
        'Solo puede subir el equipo que dijo "quiero" al canto anterior. Si cantaste vos, no podés volver a subir hasta que el rival lo haga.',
        'Se canta en tu turno.'] },
      { h: 'Envido', p: [
        'Se juega durante la primera baza, antes de que todos hayan tirado su primera carta. Los cantos son Envido (2 puntos), Real Envido (3) y Falta Envido (los puntos que le faltan al que va ganando para llegar a la meta, mínimo 1).',
        'Subidas permitidas: Envido puede repetirse hasta 2 veces y subirse a Real o Falta; Real solo sube a Falta; Falta no se sube.',
        'No quiero: quien cantó suma 1 punto si fue un solo canto; si hubo subidas, suma lo que valían, juntos, los cantos anteriores (ej.: Envido + Envido + Real y no quiero: 4 puntos).',
        'Tantos: con dos cartas del mismo palo valen 20 + la suma de ambas (las figuras 10, 11 y 12 valen 0). Si no tenés dos del mismo palo, valés la carta más alta (las figuras valen 0). Se cuentan las cartas originales de la mano aunque ya las hayas tirado.',
        'Gana el equipo con el mejor tanto individual. Si hay empate, gana el primero en orden de juego a partir del mano.'] },
      { h: 'El envido "va primero"', p: [
        'Si te cantan Truco (solo el primer canto, no Retruco ni Vale cuatro) y todavía no se jugó la primera baza, podés responder cantando Envido antes de contestar el truco. Una vez aceptado el truco ya no se puede cantar envido.'] },
      { h: 'Irse al mazo', p: ['En tu turno podés irte al mazo: abandonás la mano y el equipo rival suma los puntos que estaban en juego (1 si no hubo truco; 2, 3 o 4 según el truco aceptado).'] },
      { h: 'Puntaje y fin de la partida', p: ['Los puntos se acumulan corridos (sin "malas" ni "buenas"). Gana el primer equipo que llega a 15 o 30. Si pasa del límite también gana.'] },
      { h: 'Cómo se juega una carta', p: [
        'Tocá una carta y mantenela: se levanta. Soltala sin moverla (toque corto) para jugarla. Para jugarla arrastrándola, llevala hacia arriba (a la mesa). Si te arrepentís, arrastrala hacia abajo y soltala sin llegar a la mesa.',
        'El marcador muestra los puntos con fósforos agrupados de a cinco.'] },
      { h: 'Ritmo y voces', p: [
        'El host elige el ritmo en el lobby: Rápido (esperas cortas), Normal o Animado (los bots piensan más y el reparto de la mano siguiente tarda un poco más), para que la partida no pase volando.',
        'Cada canto se dice en voz alta (¡Truco!, ¡Quiero!, Me voy al mazo…) con la voz de tu celular. Podés bajarla o apagarla sin tocar los efectos desde el botón 🔊.'] },
      { h: 'Apuestas en el truco', p: [
        'El host puede fijar una apuesta por jugador en el lobby. Se descuenta al empezar. Cada humano del equipo ganador cobra el doble de lo que puso.',
        'Contra bots se gana o se pierde 1 vez la apuesta (los bots son "la casa" y no tienen saldo).',
        'Si el host termina la partida a medias, se devuelven todas las apuestas.'] },
      { h: 'Se puede', ok: [
        'Cantar envido en la primera baza y subirlo.',
        'Cantar truco en tu turno y subirlo si aceptaste el anterior.',
        'Irte al mazo en tu turno.',
        'Cambiar de equipo y ponerle nombre a los equipos en el lobby.',
        'Agregar o quitar bots (solo el host, en el lobby).',
        'Reiniciar la mano (🔄): se reparte de nuevo y se pierde lo jugado, sin sumar puntos. Cualquier jugador puede, pensado para arreglar errores.',
        'Terminar la partida (solo el host): se devuelven las apuestas.',
        'Reconectarte: si cerrás la app volvés a la partida desde el inicio.'] },
      { h: 'No se puede', no: [
        'Jugar una carta fuera de tu turno.',
        'Cantar envido una vez terminada la primera baza o con el truco ya aceptado.',
        'Subir un canto que hiciste vos o responder uno de tu propio equipo.',
        'Cantar flor: no existe en esta versión.',
        'Empezar con equipos desparejos (1v1, 2v2 o 3v3).',
        'Pasar de 6 jugadores en total.',
        'Unirte con la partida ya empezada, ni salirte a mitad (solo el host puede terminarla).',
        'Empezar la partida si algún jugador no tiene saldo para cubrir la apuesta.'] },
      { h: 'Glosario', tbl: [
        ['Mano', 'El jugador que abre la baza; rota en cada mano'], ['Baza', 'Una ronda en la que cada uno tira una carta'],
        ['Parda', 'Empate de cartas en una baza'], ['Tanto', 'Los puntos de envido de una mano'], ['Mazo', 'Abandonar la mano'], ['Ancho', 'El 1']] },
    ] },

  bj: {
    ic: '♠️', t: 'Blackjack', s: [
      { h: 'Objetivo', p: ['Sumar más que la banca sin pasarte de 21. Se juega contra la banca (no contra los demás): en la mesa podés sentarte hasta 8 jugadores y todos juegan su mano a la vez.'] },
      { h: 'Valor de las cartas', tbl: [['2 a 10', 'Su número'], ['J, Q, K', '10'], ['As', '11, o 1 si con 11 te pasarías (se ajusta solo)']] },
      { h: 'Cómo es una ronda', p: [
        '1) Apuesta: elegí fichas (10, 50, 100, 500, 1K) y apretá "Repartir". Podés limpiar o repetir la apuesta anterior. Si no apostás, mirás la ronda.',
        '2) Reparto: cada jugador con apuesta recibe 2 cartas; la banca, una a la vista y una tapada.',
        '3) Turnos: juegan de a uno, en el orden de la mesa. Cuando todos terminaron, la banca da vuelta su carta y juega.',
        '4) Pago: se cobra al instante y arranca una nueva ronda (sola a los 15 segundos o apretando "Nueva ronda").',
        'Se usa un mazo de 52 cartas nuevo y mezclado en cada ronda.'] },
      { h: 'Tus opciones', tbl: [
        ['Pedir', 'Te dan una carta más. Si pasás de 21 te pasás y perdés la apuesta.'],
        ['Plantarse', 'Te quedás con lo que tenés.'],
        ['Doblar', 'Solo con tus 2 primeras cartas: duplicás la apuesta, recibís una sola carta y te plantás automáticamente. Hace falta saldo para cubrirla.']] },
      { h: 'Reglas de la banca', p: [
        'La banca pide hasta llegar a 17 o más y se planta siempre en 17 (también en 17 con as). Si todos los jugadores se pasaron o tienen blackjack, la banca no pide.',
        'Si la banca muestra 10 o as, mira enseguida si tiene blackjack: si lo tiene, la ronda termina en el acto.'] },
      { h: 'Pagos', tbl: [
        ['Ganás', 'Cobrás 1 a 1 (te devuelven tu apuesta más otro tanto igual)'],
        ['Blackjack (as + figura/10 con 2 cartas)', 'Paga 3 a 2 (apostás 100, cobrás 250 en total)'],
        ['Empate', 'Te devuelven la apuesta'],
        ['Perdés / te pasás', 'Perdés la apuesta'],
        ['Blackjack tuyo y de la banca', 'Empate']] },
      { h: 'Tiempos', p: ['Tenés 30 segundos por jugada. Si no hacés nada, te plantás solo. Si te quedás sin conexión, pasa lo mismo.'] },
      { h: 'Voces', p: ['Una voz cuenta lo que pasa en voz alta con frases cortas: "Ana pide", "Beto se planta", "Caro se pasa", "Blackjack para Ana", "La banca saca 19", "Gana Ana". Nunca dice la carta tapada de la banca. Se puede bajar o apagar desde el botón 🔊 sin tocar los efectos.'] },
      { h: 'Se puede', ok: [
        'Apostar sumando fichas (10, 50, 100, 500 y 1K) hasta 100.000 por mano.',
        'Sentarte en cualquier momento: si la ronda ya empezó, esperás a la próxima.',
        'Doblar con 2 cartas si tenés saldo.',
        'Levantarte de la mesa entre rondas (se devuelve la apuesta si todavía no repartieron).',
        'Mirar la mesa sin apostar.'] },
      { h: 'No se puede', no: [
        'Dividir pares (split), pedir seguro ni rendirte: no existen en esta versión.',
        'Doblar con más de 2 cartas.',
        'Cambiar la apuesta una vez repartido.',
        'Levantarte en medio de tu mano.',
        'Apostar más de tu saldo ni más de 100.000 por mano (al doblar, la apuesta de esa mano puede llegar a 200.000).',
        'Pedir carta fuera de tu turno.'] },
    ] },

  rl: {
    ic: '🎡', t: 'Ruleta', s: [
      { h: 'Objetivo', p: [
        'Apostar a dónde va a caer la bola. Ruleta americana: 38 casilleros, del 1 al 36 más el 0 y el 00 (los dos verdes). La mesa es compartida: todos ven el mismo giro y cada uno juega con sus propias fichas.',
        'El resultado lo sortea el servidor con un generador aleatorio seguro: cada casillero (incluidos el 0 y el 00) tiene exactamente 1 chance en 38 y los giros anteriores no influyen en el siguiente. Con dos ceros la ventaja de la casa sube (5,26 %; la canasta, 7,89 %) respecto de la ruleta europea. La plata es ficticia.'] },
      { h: 'Cómo es una ronda', p: [
        '1) Apuestas: elegí una ficha (10, 50, 100, 500, 1K) y tocá la mesa. La cuenta regresiva de 20 segundos arranca con la primera ficha de cualquier jugador.',
        '2) "¡No va más!": se cierran las apuestas y gira la rueda (unos 7 segundos): la bola sale contra el sentido de giro, rebota en los diamantes y cae en el casillero que sorteó el servidor.',
        '3) Resultado: se resalta el número ganador, las fichas ganadoras viajan hacia tu saldo y las perdedoras se barren; se paga al instante y se ve cuánto ganó o perdió cada uno. A los 7 segundos empieza otra ronda.',
        'Si todos retiran sus apuestas antes de que termine la cuenta, no se gira.'] },
      { h: 'Apuestas y pagos', p: ['"Paga N a 1" significa que, además de recuperar tu ficha, cobrás N veces lo apostado.'], tbl: [
        ['Pleno (1 número, también el 0 y el 00)', 'Paga 35 a 1'],
        ['Caballo (2 números pegados; también 0-00, 0-1, 0-2, 00-2, 00-3)', 'Paga 17 a 1'],
        ['Calle (3 números de una fila)', 'Paga 11 a 1'],
        ['Trío con los ceros (0-1-2, 0-00-2 o 00-2-3)', 'Paga 11 a 1'],
        ['Cuadro (4 números en cuadrado)', 'Paga 8 a 1'],
        ['Línea (6 números: dos filas seguidas)', 'Paga 5 a 1'],
        ['Canasta (0-00-1-2-3)', 'Paga 6 a 1'],
        ['Docena (1ª 12, 2ª 12, 3ª 12)', 'Paga 2 a 1'],
        ['Columna (2:1)', 'Paga 2 a 1'],
        ['Rojo / Negro', 'Paga 1 a 1'],
        ['Par / Impar', 'Paga 1 a 1'],
        ['1-18 (falta) / 19-36 (pasa)', 'Paga 1 a 1']] },
      { h: 'El 0 y el 00', p: ['Cuando sale el 0 o el 00 (verdes), pierden todas las apuestas externas: docenas, columnas, rojo/negro, par/impar y 1-18/19-36. No existe "la partage" ni "en prisión". Solo ganan las apuestas que incluyan ese cero. En la mesa, el 0 está arriba sobre el 1 y la mitad del 2, y el 00 sobre la otra mitad del 2 y el 3.'] },
      { h: 'Cómo apostar: tocar la mesa', p: [
        'Tocá el centro de un número para el pleno. Tocá el borde entre dos números para el caballo, la esquina entre cuatro para el cuadro, el borde exterior (del lado de las docenas) de una fila para la calle y el de la línea entre dos filas para la línea; los puntos de arriba, entre el 0, el 00 y el 1-2-3, son los caballos y tríos de los ceros y, en la esquina, la canasta. La ficha queda apilada en el punto exacto, con el total visible.',
        'En pantallas chicas (celular acostado) los bordes son muy finos: ahí se toca el número y se usa la lupa para el resto.',
        'Las apuestas externas (docenas, columnas, rojo/negro, par/impar, 1-18/19-36) se tocan en su casillero.'] },
      { h: 'La lupa y la corona', p: [
        'Mantené apretado un número (o tocá "🔍 Lupa" y después el número) y se abre una vista ampliada con ese número y su entorno. Alrededor aparecen todas las posiciones tocables: el pleno en el centro, 4 caballos en los bordes, 4 cuadros en las esquinas y, más afuera, la calle y las 2 líneas (12 posiciones en un número del medio). En la fila de arriba (1, 2, 3) aparecen también los ceros y la canasta; la lupa de los ceros muestra todas las apuestas que los incluyen.',
        'Cada posición indica cuántos números cubre (×1, ×2, ×3, ×4, ×6) y tus fichas puestas se ven encima. Al mantener apretada una posición se iluminan los números que cubre y se lee cuánto paga.',
        '👑 Corona: pone de un toque una ficha en cada una de esas posiciones, con tantas unidades como números cubre (pleno 1, caballo 2, calle 3, cuadro 4, línea 6, canasta 5) × la ficha elegida. Cada posición se juega y se paga por separado, y "Deshacer" saca la corona entera de una vez. Si no alcanza el saldo, no se pone nada.'] },
      { h: 'Herramientas', tbl: [
        ['↶ Deshacer', 'Saca la última jugada que hiciste (una ficha, o la corona entera) y te la devuelve'], ['Limpiar', 'Retira todas tus apuestas'],
        ['Repetir', 'Vuelve a poner las apuestas de la ronda anterior'], ['×2', 'Duplica todas tus apuestas actuales'], ['🔍 Lupa', 'Modo lupa: tocar un número abre la vista ampliada']] },
      { h: 'Voces', p: ['La mesa la canta una voz con frases cortas: "Hagan sus juegos" al abrirse la ronda, "No va más" al cerrarse las apuestas, "Sale el 17, negro" (o "Sale el cero" / "Sale el doble cero") cuando la bola se frena (nunca antes) y "Gana Ana 360" con lo que ganó cada uno (si son muchos, se resume). Se puede bajar o apagar desde el botón 🔊 sin tocar los efectos.'] },
      { h: 'Se puede', ok: [
        'Apostar a muchos casilleros en la misma ronda.',
        'Poner varias fichas en el mismo casillero (hasta 100.000 ahí y 1.000.000 en total por ronda).',
        'Deshacer, limpiar, repetir y doblar mientras las apuestas estén abiertas.',
        'Entrar o salir de la mesa cuando quieras: tus apuestas ya puestas igual se juegan y se pagan.',
        'Ver el historial de los últimos 14 números y los calientes y fríos de los últimos 30 giros.'] },
      { h: 'No se puede', no: [
        'Apostar después de "¡No va más!".',
        'Armar combinaciones que no existen en la mesa (por ejemplo, 1 y 5, 0 con el 3, o dos números lejanos).',
        'Apostar sin saldo suficiente para la ficha.',
        'Retirar apuestas una vez cerrada la ronda.',
        'Doblar o repetir si el saldo no alcanza.'] },
    ] },

  dr: {
    ic: '✏️', t: 'Dibuja y adivina', s: [
      { h: 'Objetivo', p: ['Juego de 2 a 12 jugadores. En cada turno uno dibuja una palabra y los demás tienen que adivinarla escribiéndola. Gana quien más puntos junte al terminar todos los turnos.'] },
      { h: 'Cómo es la partida', p: [
        'El host elige cuántas rondas se juegan (1, 2 o 3): en cada ronda todos dibujan una vez.',
        '1) Elección: el que dibuja ve 3 palabras y elige una (15 segundos; si no elige, se toma la primera).',
        '2) Dibujo: 75 segundos (los ves en el anillo del reloj). Los demás ven el dibujo en vivo y la palabra como casilleros vacíos (uno por letra). A los 40% y 70% del tiempo se revela una letra como pista (en palabras muy cortas, la segunda pista puede no aparecer). Cuando alguien acierta se ve una burbuja sobre el dibujo y sus puntos suben en la lista de jugadores.',
        '3) Fin del turno: termina cuando todos adivinaron o se acaba el tiempo. Se muestra la palabra y los puntos de ese turno.',
        'Después de 6 segundos arranca el siguiente turno con otro dibujante. Al final de la partida se muestra el podio con todos los puntajes.'] },
      { h: 'Puntos', tbl: [
        ['Adivinar', '100 puntos + hasta 150 más según el tiempo que quedaba (cuanto antes, más)'],
        ['Ser el primero en adivinar', '+25 puntos'],
        ['Dibujar', 'Por cada jugador que acierta: 40 puntos + hasta 30 más según el tiempo que quedaba'],
        ['Nadie adivina', 'Nadie suma en ese turno']] },
      { h: 'Cómo se adivina', p: [
        'Escribí tu respuesta y mandala. No importan las mayúsculas, los acentos ni los espacios de más.',
        'La palabra tiene que ser exacta. Si tu respuesta difiere en una sola letra (falta, sobra o está cambiada) en palabras de 5 o más letras, te aparece "🔥 ¡Casi!" (solo lo ves vos).',
        'Los intentos incorrectos los ven todos en el chat, así que sirven de pista.',
        'Cuando acertás, tu respuesta no se muestra en el chat para no spoilear a los demás.'] },
      { h: 'Herramientas del dibujante', tbl: [
        ['Colores', '12 colores para elegir'], ['Grosor', '3 tamaños de trazo'], ['Lápiz y goma', 'La goma borra hasta dejar el papel limpio'],
        ['Deshacer (↶)', 'Quita el último trazo'], ['Borrar todo (🗑)', 'Limpia toda la pizarra: se toca dos veces ("¿Seguro?") para no perder el dibujo sin querer']] },
      { h: 'Apuesta', p: ['El host puede fijar una apuesta por jugador. Se descuenta al empezar y el pozo completo es para quien termine con más puntos (si hay empate, se reparte en partes iguales y, si no divide exacto, el resto va al primero). Si el host cancela la partida antes de terminar, se devuelven las apuestas.'] },
      { h: 'Voces', p: ['Una voz anuncia lo importante con frases cortas: "Dibuja Ana", "¡Beto acertó!", "Se acabó el tiempo, era perro" y "Ganó Caro". La palabra solo se dice cuando el turno ya terminó, nunca antes. Se puede bajar o apagar desde el botón 🔊 sin tocar los efectos.'] },
      { h: 'Se puede', ok: [
        'Dibujar lo que quieras: formas, símbolos, flechas, cosas relacionadas.',
        'Escribir intentos todas las veces que quieras hasta acertar.',
        'Deshacer, borrar todo y cambiar de color o grosor cuantas veces quieras.',
        'Ver los puntos de todos arriba, y quién ya adivinó (✅).',
        'Volver a entrar si cerrás la app: el dibujo se recupera.'] },
      { h: 'No se puede', no: [
        'Escribir letras o números en el dibujo, hablar o dar pistas por el chat siendo el dibujante: es regla de honor, la app no lo controla.',
        'Escribir el nombre de la palabra si sos el dibujante: no podés adivinar tu propio dibujo.',
        'Adivinar más de una vez el mismo turno ni escribir luego de acertar.',
        'Dibujar si no es tu turno.',
        'Entrar con la partida empezada, ni salirte en medio (solo el host puede cancelarla).',
        'Empezar con menos de 2 jugadores ni con alguien sin saldo para la apuesta.',
        'Superar los 12 jugadores.'] },
    ] },
};

// ---------- buscador y panel ----------
const mFold1 = (c) => [...c.normalize('NFD')][0].toLowerCase();
const mFold = (s) => [...String(s)].map(mFold1).join('');
const mText = (sec) => mFold([sec.h, ...(sec.p || []), ...(sec.ok || []), ...(sec.no || []), ...(sec.tbl || []).flat()].join(' \n '));
const mState = { tab: 'all', q: '' };
function mHl(text, terms) {
  const ch = [...text], f = ch.map(mFold1), mark = new Array(ch.length).fill(false);
  for (const t of terms) {
    const ta = [...t];
    for (let i = 0; i + ta.length <= f.length; i++) {
      let ok = true;
      for (let k = 0; k < ta.length; k++) if (f[i + k] !== ta[k]) { ok = false; break; }
      if (ok) for (let k = 0; k < ta.length; k++) mark[i + k] = true;
    }
  }
  let out = '', open = false;
  ch.forEach((c, i) => { if (mark[i] && !open) { out += '<mark>'; open = true; } if (!mark[i] && open) { out += '</mark>'; open = false; } out += esc(c); });
  return out + (open ? '</mark>' : '');
}
function mSection(sec, terms, forceOpen) {
  const H = (t) => (terms.length ? mHl(t, terms) : esc(t));
  let b = '';
  (sec.p || []).forEach((t) => (b += `<p>${H(t)}</p>`));
  if (sec.tbl) b += `<div class="mtbl">${sec.tbl.map(([a, c]) => `<div><b>${H(a)}</b><span>${H(c)}</span></div>`).join('')}</div>`;
  if (sec.ok) b += `<ul class="mok">${sec.ok.map((t) => `<li>${H(t)}</li>`).join('')}</ul>`;
  if (sec.no) b += `<ul class="mno">${sec.no.map((t) => `<li>${H(t)}</li>`).join('')}</ul>`;
  const kind = sec.ok ? 'ok' : sec.no ? 'no' : '';
  return `<details class="msec ${kind}" ${forceOpen ? 'open' : ''}><summary>${sec.ok ? '✅ ' : sec.no ? '❌ ' : ''}${H(sec.h)}</summary><div class="mbody">${b}</div></details>`;
}
function mRender() {
  mState.q = $('mq').value;
  const terms = mFold(mState.q).split(/\s+/).filter(Boolean);
  const keys = mState.tab === 'all' ? Object.keys(MANUAL) : [mState.tab];
  let html = '', n = 0;
  for (const k of keys) {
    const g = MANUAL[k];
    const secs = g.s.filter((s) => terms.every((t) => mText(s).includes(t)));
    if (!secs.length) continue;
    n += secs.length;
    html += `<div class="mgame"><div class="serif mg">${g.ic} ${g.t}</div>${secs.map((s) => mSection(s, terms, terms.length > 0 || mState.tab !== 'all' && s === g.s[0])).join('')}</div>`;
  }
  $('mres').innerHTML = html || `<div class="box" style="text-align:center">No encontré nada para “${esc(mState.q)}”.<br><small style="opacity:.7">Probá con otra palabra (ej: doblar, envido, cero, puntos, apuesta).</small></div>`;
  $('mcount').textContent = terms.length ? `${n} resultado${n === 1 ? '' : 's'}` : '';
}
function mTab(t) { mState.tab = t; document.querySelectorAll('#mtabs button').forEach((b) => b.classList.toggle('sel', b.dataset.t === t)); mRender(); Snd.click(); }
function openManual(tab) {
  closeManual();
  mState.tab = tab || (MANUAL[screen] ? screen : 'all'); mState.q = '';
  const el = document.createElement('div');
  el.id = 'manual';
  el.innerHTML = `<div class="mwrap"><div class="mhead"><b class="serif"><span class="em">📖</span> <span class="gold">Manual de reglas</span></b><button class="sec sm" onclick="closeManual()">✕ Cerrar</button></div>
    <input id="mq" type="search" placeholder="Buscar en el manual…" oninput="mRender()" autocomplete="off">
    <div class="mtabs" id="mtabs"><button data-t="all" onclick="mTab('all')">Todos</button>${Object.entries(MANUAL).map(([k, g]) => `<button data-t="${k}" onclick="mTab('${k}')">${g.ic} ${g.t}</button>`).join('')}</div>
    <div class="me" id="mcount" style="min-height:16px"></div><div id="mres"></div></div>`;
  document.body.appendChild(el);
  document.body.classList.add('noscroll');
  mTab(mState.tab);
}
function closeManual() { const e = $('manual'); if (e) e.remove(); document.body.classList.remove('noscroll'); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeManual(); });
