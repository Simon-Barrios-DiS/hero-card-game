# Habilidades · primera versión

Cinco habilidades en **17 cartas**. Ya están implementadas en el motor, la IA, la interfaz y la validación. Este documento fija las mecánicas, los números y el roster vigentes.

## Principios

- **Una habilidad por carta.** Nada de combinaciones.
- **Se pagan con stats.** Las cartas elegidas están entre 200 y 243 de total (mediana del catálogo: 261). Esa diferencia con la mediana es el presupuesto de la habilidad; no se recorta nada más en este primer pase.
- **Legibles en la mesa.** Todas se resuelven en el duelo, sin estados persistentes ni memoria entre combates.
- **Cinco ejes distintos.** Control (Sabotaje), defensa (Muro), pico (Ráfaga), apoyo (Líder) y resistencia (Ancla).

## Orden de resolución

Por cada duelo, de izquierda a derecha:

1. **Stat base** de la cualidad sorteada.
2. **Formación**: +5 si la mano completa comparte editorial y alineación.
3. **Buffs propios**: Ráfaga (+2, o +5 en VEL), Ancla (+6) y Líder (+1 a adyacentes).
4. **Debuffs rivales**: Sabotaje (−2 en los dos duelos adyacentes), salvo que la carta tenga Ancla.
5. **Clamp** a 0-100.
6. **Comparación** de valores.
7. **Conversiones**: Sabotaje no puede ganar su duelo; Muro convierte derrota en empate.
8. **Ancla** convierte empate en victoria.

Las conversiones van después de comparar para que el orden sea fácil de explicar: primero se calculan los números, luego se ajusta el resultado.

## Las cinco habilidades

### Sabotaje · control

> Resta **−2** a los dos duelos adyacentes del rival (izquierda y derecha). No puede ganar su propio duelo: si va por delante, ese duelo queda en empate. No se acumula: dos Sabotaje en la mesa siguen restando −2, no −4.

- **Lectura**: se coloca en un duelo que iba a perder y convierte el sacrificio en presión sobre sus vecinos.
- **Contra**: Ancla ignora el −2. Un Sabotaje contra otro Sabotaje no suma.
- **Por qué −2 y solo adyacente**: con la escala actual (media 52, desviación 18), un castigo global de −6 movía cuatro duelos a la vez y disparaba el winrate del mazo. Limitar el alcance a los vecinos y bajar el número deja la habilidad en control posicional, no en un borrado de combate.

### Muro · defensa

> Su duelo **no puede perderse**: si va por detrás, queda en empate.

- **Lectura**: permite aparcar un tanque en la cualidad donde es flojo y negar una derrota. No gana el duelo, solo lo salva.
- **Contra**: Ancla convierte ese empate en victoria. Ráfaga y Líder no lo afectan.
- **Por qué no "inmune a todo"**: negar una derrota ya vale un tercio del combate; inmunizar además lo haría obligatorio en todo mazo.

### Ráfaga · pico

> Suma **+2** en su duelo. Si la cualidad del duelo es **VEL**, suma **+5**.

- **Lectura**: el speedster tiene un duelo más seguro, pero solo si cae en la lane correcta.
- **Contra**: Muro no la detiene (Muro solo salva derrotas; Ráfaga suele ganar). El clamp a 100 limita el exceso, por eso se asigna a VEL 80-90, no a 96.
- **Por qué +2/+5**: el +5 en VEL empuja al especialista por encima del corte sin llegar al techo; el +2 fuera de VEL evita que la carta sea inútil cuando la lane no acompaña.

### Líder · apoyo

> Suma **+1** a los dos duelos adyacentes de su dueño (no al suyo). En un extremo, solo al vecino que existe.

- **Lectura**: se coloca entre dos cartas fuertes para empujar dos duelos. Es la habilidad más posicional.
- **Contra**: no se acumula con otro Líder en la misma lane (toma el mayor, no la suma). Sabotaje puede comerse el +1.
- **Por qué +1**: el Líder ya paga la habilidad con stats; sumar más convertía cada lane vecina en una victoria casi automática y el efecto se multiplicaba al combinar varios Líderes.

### Ancla · resistencia

> Suma **+6** en su duelo, **ignora Sabotaje** y **gana los empates**. Si las dos cartas del duelo tienen Ancla, el empate se mantiene.

- **Lectura**: carta estoica que sostiene la lane. Sirve para cerrar un duelo igualado y para no depender del rival.
- **Contra**: Ráfaga y Líder no la afectan; Muro la convierte en ganadora de un empate que Muro acaba de crear (Muro primero, Ancla después).
- **Por qué +6**: sin el plus, ganar empates era demasiado raro y la carta dependía de la formación. El +6 le da un duelo propio sin convertirla en una segunda Ráfaga.

## Roster (17 cartas)

Stats finales actuales. La columna **margen** es la mediana (261) menos el total de la carta; debe cubrir el coste.

### Sabotaje (4)

| Carta | ID | Stats INT/FUE/VEL/RES/CBT | Total | Rol | Margen |
|---|---:|---|---:|---|---:|
| Riddler | 558 | 84/35/31/25/25 | 200 | Especialista | 61 |
| Professor X | 527 | 84/34/31/30/30 | 209 | Especialista | 52 |
| Leader | 401 | 84/35/31/30/37 | 217 | Especialista | 44 |
| MODOK | 463 | 84/39/41/32/26 | 222 | Especialista | 39 |

### Muro (4)

| Carta | ID | Stats INT/FUE/VEL/RES/CBT | Total | Rol | Margen |
|---|---:|---|---:|---|---:|
| Claire Bennet | 178 | 29/34/31/77/29 | 200 | Especialista | 61 |
| Mr Immortal | 475 | 39/35/28/77/28 | 207 | Especialista | 54 |
| Man-Thing | 428 | 39/47/28/77/35 | 226 | Especialista | 35 |
| Deadman | 212 | 39/35/47/77/37 | 235 | Especialista | 26 |

### Ráfaga (3)

| Carta | ID | Stats INT/FUE/VEL/RES/CBT | Total | Rol | Margen |
|---|---:|---|---:|---|---:|
| Luna | 419 | 30/33/83/30/30 | 206 | Especialista | 55 |
| Kid Flash | 384 | 25/31/90/42/28 | 216 | Especialista | 45 |
| Dash | 209 | 30/36/90/53/30 | 239 | Especialista | 22 |

### Líder (3)

| Carta | ID | Stats INT/FUE/VEL/RES/CBT | Total | Rol | Margen |
|---|---:|---|---:|---|---:|
| Red Skull | 550 | 61/35/31/29/66 | 222 | Base | 39 |
| Ant-Man | 30 | 84/39/39/33/29 | 224 | Especialista | 37 |
| Cyclops | 196 | 61/35/39/42/66 | 243 | Base | 18 |

### Ancla (3)

| Carta | ID | Stats INT/FUE/VEL/RES/CBT | Total | Rol | Margen |
|---|---:|---|---:|---|---:|
| Raven | 542 | 39/35/44/70/35 | 223 | Versátil | 38 |
| Jean-Luc Picard | 357 | 70/35/35/35/55 | 230 | Versátil | 31 |
| James T. Kirk | 353 | 56/35/35/35/71 | 232 | Versátil | 29 |

**Dash** (22) y **Cyclops** (18) quedan 3 y 2 puntos por debajo de su coste. Es dentro del ruido de redondeo; si se quiere ser estricto, se les quita 3 y 2 puntos a su segunda cualidad más alta en el mismo lote.

## Cómo está implementado

### Datos

- `src/game/abilities.ts`: tipos, definiciones y constantes (`SABOTAJE_PENALTY`, `RAFAGA_BONUS`, `RAFAGA_SPEED_BONUS`, `LIDER_BONUS`, `ANCLA_BONUS`), además de `resolveCombat`.
- `src/data/heroAbilities.ts`: `Record<number, AbilityId>` con las 17 cartas y `abilityOf`.
- **Sin migración**: la habilidad se deriva del ID. El motor y la UI llaman a `abilityOf(hero.id)`; no hace falta columna en Postgres ni campo nuevo en `Hero`.

### Motor

- `revealCombat` delega en `resolveCombat`, que aplica el pipeline completo y devuelve los valores efectivos, las notas y las conversiones.
- `DuelResult` gana campos opcionales: `playerAbility`, `opponentAbility`, `playerAbilityDelta`, `opponentAbilityDelta`, `playerAbilityNote`, `opponentAbilityNote`.
- Los duelos siguen siendo puros: mismas entradas, mismos resultados.

### Interfaz

- Badge de habilidad en `HandCard`, `HeroCard` y `DuelLane`.
- En el resumen del combate, una línea por habilidad activada («Sabotaje −2», «Muro: derrota salvada»).
- `RulesModal` y la ficha del héroe explican las cinco habilidades.

### IA

`chooseAiMove` entiende las habilidades: valora Ráfaga y Ancla en su duelo, busca el empate de Ancla, coloca Muro en la lane más floja, planifica Sabotaje en lanes interiores y Líder junto a las cartas fuertes. Sin esto, la simulación mediría mal el valor real.

### Validación

1. `npm run abilities:check`: 30 comprobaciones deterministas de las cinco habilidades, las conversiones, la formación y el clamp.
2. `npm run abilities:simulate`: mide activaciones, espejos y mazos con y sin habilidad.
3. `npm run balance:check`: la capa de stats no cambia.
4. `STYLE=ai npm run simulate 300`: la banda IA vs IA debe seguir en 45-55 %.
5. `npm run balance:export`: el libro incluye la columna de habilidad.

## Decisiones cerradas

1. **Sabotaje**: −2 y solo a los dos duelos adyacentes; no puede ganar el suyo.
2. **Ráfaga**: +2 general, +5 en VEL.
3. **Líder**: +1 a cada vecino, sin acumulación.
4. **Ancla**: +6 propio, ignora Sabotaje y gana empates (dos Anclas se anulan).
5. **Visibilidad**: la habilidad se muestra en la carta y en el duelo, pero no se anuncia antes del reveal.
