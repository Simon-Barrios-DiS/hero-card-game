# Balance de cartas

Herramientas para evaluar y ajustar las 563 cartas sin perder el hilo. El libro es un taller de análisis; los cambios viven en dos capas de código (`balanceBaseline.ts` y `balanceOverrides.ts`) y se aplican al sembrar y al leer.

El **pase de valores ya está aplicado** a todo el catálogo: las cinco cualidades están normalizadas a una escala común y cada carta pasó por las reglas de forma. La rareza está congelada para no romper las cuotas del mazo.

## Archivos

| Archivo | Qué es |
|---|---|
| `heroes-balance.xlsx` | Libro de trabajo con 9 hojas: Instrucciones, Cartas, Valores, Resumen, Formaciones, Mazos, Simulaciones, Cambios y una hoja oculta de datos. |
| `cartas.csv` | La misma tabla de cartas en CSV (`;`, UTF-8 con BOM) para abrir en Excel, Sheets o analizarla con scripts. |
| `valores-preview.csv` | Laboratorio de valores: actual → normalizado → final, rol en cada etapa, cobertura, banderas y acción sugerida por carta. |
| `../scripts/balance-export.ts` | Generador del libro y los CSV. Lee el espejo público de Superhero API. |
| `../scripts/balance-baseline.ts` | Genera `src/data/balanceBaseline.ts` (stats finales de las 563 cartas + IDs con rareza congelada). |
| `../scripts/balance-values.ts` | Lógica pura de normalización, forma, roles y banderas. |
| `../scripts/balance-check.ts` | Valida la línea base, los overrides y la rareza congelada. |
| `../scripts/simulator.ts` | Simulador rápido: presets de mazo, informe detallado y matriz de enfrentamientos. |
| `../scripts/export-fichas.ts` | Genera `fichas.json` desde el espejo: nombre real, ocupación, afiliación y alias por carta. |
| `../scripts/types-audit.ts` | Auditoría de cobertura de tipos con ficha completa frente a solo nombre. |

```bash
npm run balance:baseline  # regenera la línea base desde el espejo
npm run balance:export    # regenera el libro y los CSV
npm run balance:fichas    # regenera balance/fichas.json (contexto de tipos)
npm run balance:check     # valida la capa de balance
```

Regenerar el libro **conserva** las evaluaciones, propuestas, notas, simulaciones y cambios: se leen del libro anterior por ID de carta. Aun así, guarda una copia antes de un cambio grande.

> El catálogo del libro sale del espejo crudo (`akabab.github.io/superhero-api`), no del Worker ni de Postgres. Así el pase es determinista y no se realimenta de valores ya aplicados.

## Simulador rápido

`npm run sim` juega partidas con el motor y la IA reales usando el catálogo completo de `balance/cartas.csv`. Sirve para probar mazos y leer muchos aspectos sin abrir la app.

```bash
npm run sim                                  # abilities5 vs control, 200 partidas
npm run sim -- --games 500 --seed 42         # más muestra; misma semilla = mismos resultados
npm run sim -- --player control --opponent top
npm run sim -- --player custom --player-ids 80,195,644,1,2
npm run sim -- --compare --presets control,abilities5,top --compare-games 40
npm run sim -- --types                       # activa la capa de tipos (±3, temática)
npm run sim -- --types --type-bonus 2        # cambia la ventaja de tipo
npm run sim -- --types-compare               # A/B: sin tipos / temático ±2,±3,±4 / aleatorio
npm run sim -- --help
```

Presets: `control` (mejor mazo legal sin habilidades), `abilities5` (una por familia), `abilities17` (todas, diagnóstico), `top` (mejores stats sin cuotas), `random` (legal al azar) y `custom` (IDs).

Salida en `balance/simulador/` (ignorada por git):

- `resultados.md`: winrate, combates, duelos, márgenes, cualidades, posiciones, habilidades, formación, cartas y composición de mazos.
- `partidas.csv`, `cartas.csv`, `habilidades.csv`, `cualidades.csv`, `posiciones.csv`.
- `tipos.csv` y `tipos-ventaja.csv` con `--types`.
- `matriz.md` y `matriz.csv` con `--compare`.
- `tipos.md` y `tipos-comparacion.csv` con `--types-compare`.

El bloque `CONFIG` al inicio de `scripts/simulator.ts` fija los valores por defecto. Los CSV usan `;` y BOM para abrirlos en Excel/Sheets. La clasificación de tipos se enriquece con `balance/fichas.json` (nombre completo, ocupación, afiliación y alias); regenéralo con `npm run balance:fichas` si cambia el espejo.

### Tipos temáticos (prototipo, apagado por defecto)

Capa opcional de identidad estilo Pokémon. No sale de los stats: cada carta tiene un tipo y la tabla decide ventajas. Sin `--types` (o sin `typeRules` en `createMatch`) el motor se comporta exactamente como antes.

Ciclo: **Cósmico → Divino → Mágico → Tecnología → Humano → Mutante → Cósmico**. Cada tipo gana a los dos siguientes y pierde contra los dos anteriores; el opuesto es neutral.

| Tipo | Gana a | Pierde con |
|---|---|---|
| Cósmico | Divino, Mágico | Humano, Mutante |
| Divino | Mágico, Tecnología | Cósmico, Mutante |
| Mágico | Tecnología, Humano | Cósmico, Divino |
| Tecnología | Humano, Mutante | Divino, Mágico |
| Humano | Mutante, Cósmico | Mágico, Tecnología |
| Mutante | Cósmico, Divino | Tecnología, Humano |

La ventaja suma `bonus` (por defecto **3**) al valor del duelo y resta lo mismo al rival, después de las habilidades y antes del clamp 0-100. La IA solo la usa contra cartas rivales ya visibles.

Asignación (`src/data/heroTypes.ts`): mapa manual para las cartas icónicas, heurística por nombre/ocupación/grupo/alias y `Humano` por defecto. `--type-assignment random` reparte tipos al azar con semilla y sirve de control en el A/B.

`--types-compare` juega los mismos mazos y semillas en varios escenarios y escribe una tabla comparativa: sin tipos, temático con los bonus de `--type-bonuses` (por defecto `2,3,4`) y un control aleatorio con `--type-bonus`. Sirve para separar el efecto de la **tabla** del efecto de la **asignación**.

#### Cobertura y auditoría

`npm run types:audit` cruza `balance/cartas.csv` con `balance/fichas.json` para clasificar cada carta con la **ficha completa** (nombre real, ocupación, grupo y alias) y, en paralelo, solo con el **nombre**. `fichas.json` es el snapshot que también usa el simulador; se regenera desde el espejo con `npm run balance:fichas`. La auditoría es de solo lectura y funciona sin red.

```bash
npm run balance:fichas              # regenera balance/fichas.json desde el espejo
npm run types:audit                 # resumen de distribución, origen y cortes
npm run types:audit -- --list       # detalla el Humano que cae por defecto
npm run types:audit -- --top 200    # limita cortes y detalle al top 200
npm run types:audit -- --json       # salida legible por máquina
```

Estado actual (563 cartas):

| Vista | MUT | HUM | TEC | DIV | COS | MAG |
|---|---:|---:|---:|---:|---:|---:|
| Ficha completa | 227 (40.3 %) | 136 (24.2 %) | 56 (9.9 %) | 54 (9.6 %) | 47 (8.3 %) | 43 (7.6 %) |
| Solo nombre | 178 (31.6 %) | 192 (34.1 %) | 57 (10.1 %) | 53 (9.4 %) | 43 (7.6 %) | 40 (7.1 %) |

Origen con ficha completa: **manual 332 (59.0 %)**, **heurística 115 (20.4 %)**, **por defecto 116 (20.6 %)**.

Cortes por ranking:

| Corte | Tipos | Origen |
|---|---|---|
| Top 100 | DIV 31 · COS 28 · MUT 22 · TEC 13 · MAG 6 · **HUM 0** | 100 % manual |
| Top 200 | MUT 69 · DIV 45 · COS 36 · TEC 26 · MAG 15 · **HUM 9** | 196 manual · 4 heur. · 0 def. |

Lectura:

- El meta competitivo no depende del `Humano` por defecto: el top 100 es 100 % manual y no tiene ninguna carta Humano.
- El top 200 ya no tiene ninguna carta por defecto; las nueve `Humano` son manuales y correctas (Batman, Punisher, Black Widow y compañía).
- El `Humano` restante de la cola larga es, en su mayoría, correcto: humanos excepcionales por definición. La deuda está en personajes menores sin ficha clara, no en el meta.
- Los personajes sin poderes de otros universos (Han Solo, Spock, Stormtrooper) también caen en `Humano`: la tabla no tiene un tipo «alienígena» y `Cósmico` está reservado a poder de escala universal.
- El simulador ya usa la ficha completa: `loadCatalog()` rellena ocupación, afiliación y alias desde `balance/fichas.json`. Si el archivo falta, avisa y clasifica solo con el nombre.
- La columna **Solo nombre** queda como diagnóstico: muestra qué pasaría sin el snapshot (HUM 34.1 % frente al 24.2 % real).

Entradas manuales cerradas en la cola larga: **Siren (602)** → Divino (Hila, hermana gemela de Mera), **Gog (288)** → Divino (viejo dios de DC, hermano de Magog) y **Thundra (665)** → Mutante (Femizon modificada genéticamente). Con ellas el `Humano` por defecto baja a 116 cartas y el top 200 queda sin clasificaciones por defecto.

La caché de clasificación se indexa por `id` **y** texto clasificable, de modo que una llamada con solo el nombre no comparte resultado con otra de ficha completa. `clearHeroTypeCache()` vacía ambas cachés para scripts que comparan asignaciones.

## Las hojas

- **Instrucciones**: metodología, reglas del juego que afectan al balance y plan por fases.
- **Cartas**: las 563 cartas con los stats finales. Incluye percentil, z-score, estado y columnas editables (evaluación, decisión, prioridad, notas y valores propuestos).
- **Valores**: tres bloques por carta — **actual** (espejo), **normalizado** (z-score) y **final** (normalizado + forma). Muestra rol en cada etapa, total, pico, suelo, rango, cobertura, banderas y acción sugerida. Decisión y Notas son editables.
- **Resumen**: indicadores, distribución por cualidad, rareza congelada, roles finales, grupos de formación, correlaciones, top/bottom y alertas.
- **Formaciones**: cartas por grupo (editorial + alineación) y probabilidad de robar una mano de 5 del mismo grupo.
- **Mazos**: laboratorio para pegar 30 nombres y validar medias, cuotas de rareza y formación.
- **Simulaciones**: registro de corridas con la línea base ya cargada.
- **Cambios**: changelog de ajustes con antes/después y resultado.

## Cómo leer una carta

La **media** (INT, FUE, VEL, RES, CBT) es el número que se muestra y define la rareza congelada, pero **no decide los duelos**. Cada duelo compara una sola cualidad. Por eso importan más:

- **Suma**: cuánto aporta al conjunto de 5 duelos.
- **Rango** (máx − mín): cartas especialistas frente a cartas planas.
- **Cobertura**: cuántas cualidades llegan a 70.
- **Rol**: la forma de la carta en la escala común.
- **Grupo**: si puede entrar en una formación.

Ejemplo: `84/83/96/48/58` es una Triple que cubre tres duelos y pierde dos; `68/68/68/68/68` sería una Equilibrada. Ninguna es estrictamente mejor: depende de las cualidades que salgan y de cómo se coloque.

## El pase de valores (aplicado)

### El problema

Las cinco cualidades no estaban en la misma escala: INT media 64,5 y FUE media 41,9. Un 80 en INT y un 80 en FUE no valían lo mismo. Eso hacía que las habilidades planas (`-6`, `+10`) fueran más fuertes en unas cualidades que en otras y que la IA comparase peras con manzanas.

### La normalización

Un **z-score por cualidad**: cada valor se mide en desviaciones respecto a la media de su propia cualidad y se recoloca en una escala común de **media 52 y desviación 18**.

| Cualidad | Media de entrada | Desv. de entrada | Media final | Desv. final |
|---|---:|---:|---:|---:|
| Inteligencia | 64,5 | 20,0 | 53,6 | 16,5 |
| Fuerza | 41,9 | 33,2 | 53,1 | 18,1 |
| Velocidad | 40,2 | 24,5 | 52,6 | 18,3 |
| Resistencia | 59,0 | 30,1 | 52,6 | 17,4 |
| Combate | 61,6 | 23,4 | 53,5 | 17,0 |

La desviación final queda algo por debajo de 18 porque el pase de forma comprime los extremos (recorta cubretodos y sube suelos).

### El pase de forma

Después de normalizar, cada carta pasa por cuatro reglas en orden. Son deterministas y usan el ID de la carta como semilla para el jitter:

1. **Cubretodo** (suelo ≥ 70): el suelo baja a 40-50 y el segundo más bajo a 52-60. Deja de cubrir las cinco cualidades.
2. **Cobertura ≥ 4**: la cuarta cualidad se limita a 60 y la quinta a 55.
3. **Pico < 65**: la cualidad más alta sube a 68-72 para dar un nicho.
4. **Suelo jugable**: si el rango es ≥ 35, todo lo que quede por debajo de 25-30 sube a ese suelo. El pico no se toca.

### Resultado

| Métrica | Actual | Normalizado | Final |
|---|---:|---:|---:|
| Total p10 / p50 / p90 | 156 / 260 / 389 | 189 / 259 / 340 | 205 / 261 / 338 |
| Total mínimo / máximo | 56 / 500 | 109 / 422 | 171 / 378 |
| Media del catálogo | 53,44 | 52,02 | 53,08 |
| 5 cualidades ≥ 75 | 25 | 4 | **0** |
| Rango ≥ 50 | 354 | 57 | 51 |
| Suelo < 25 | 302 | 67 | **0** |
| Pico < 65 | 103 | 182 | **0** |
| Cobertura ≥ 4 | 66 | 42 | **0** |
| Total < 180 | 100 | 43 | 4 |
| Alguna cualidad = 100 | 160 | 0 | 0 |
| Alguna cualidad ≤ 5 | 10 | 13 | 0 |

Las cuatro cartas que quedan por debajo de 180 de total (*Franklin Storm* 171, *Aquababy* 175, *Leech* 176, *Daphne Powell* 178) son candidatas naturales a habilidad: stats bajos a propósito, con una habilidad que las haga jugables.

### Roles finales

Cobertura = cualidades ≥ 70. La clasificación se evalúa en este orden:

| Rol | Regla | Actual | Normalizado | Final |
|---|---|---:|---:|---:|
| Cubretodo | suelo ≥ 70 | 30 | 14 | 0 |
| Cristal | pico ≥ 90 y suelo ≤ 20 | 74 | 5 | 0 |
| Triple | cobertura ≥ 3 | 98 | 51 | 66 |
| Dual | cobertura = 2 | 103 | 87 | 89 |
| Especialista | rango ≥ 40 | 197 | 98 | 174 |
| Versátil | cobertura = 1 y rango < 40 | 16 | 71 | 118 |
| Equilibrado | rango ≤ 20 y suelo ≥ 40 | 3 | 29 | 18 |
| Base | cobertura 0 y rango < 40 | 42 | 208 | 98 |

### Rareza congelada

El pase cambia las medias, así que recalcular la rareza con los umbrales 96/80 dejaría **0 SSR y 0 SR**. Para no romper las cuotas del mazo (1 SSR / 9 SR / 20 comunes), cada carta conserva la rareza que tenía antes:

- **6 SSR**, **42 SR**, **515 comunes**.
- Los IDs viven en `src/data/balanceBaseline.ts` (`FROZEN_SSR`, `FROZEN_SR`).
- La app (`src/game/rarity.ts`) y el servidor (`server/src/lib/economy.ts`) consultan `src/data/balanceTiers.ts`.
- Si algún día se vacían las listas, `HAS_FROZEN_RARITY` pasa a `false` y se vuelve a los umbrales por media.

La rareza ya no es una consecuencia de la media: es una etiqueta de diseño que se decide aparte. Recalibrarla o desacoplarla es la fase 4.

## Diagnóstico previo (30 nov 2026)

Referencia de por qué se hizo el pase. Catálogo: **563 cartas**, media global **53,44**.

### Cualidades de entrada

| Cualidad | Media | Desv. típica | Lectura |
|---|---:|---:|---|
| Inteligencia | 64,5 | 20,0 | Alta y concentrada: casi todo el mundo tiene INT decente. |
| Combate | 61,6 | 23,4 | Alta; poca discriminación entre cartas. |
| Resistencia | 59,0 | 30,1 | Media-alta y muy dispersa. |
| Fuerza | 41,9 | 33,2 | Baja y extremadamente dispersa: los pocos con FUE alta dominan. |
| Velocidad | 40,2 | 24,5 | La más baja del catálogo. |

Correlaciones destacadas: FUE–RES **0,68**, FUE–VEL **0,50**, VEL–RES **0,48**. Los perfiles “brutos” van juntos; INT y CBT son más independientes.

### Extremos

- **6 SSR**, y dos son entidades cósmicas con todo a 100: *Man of Miracles* y *One-Above-All*. Los otros cuatro: *Beyonder* (97), *General Zod* (97), *Superboy-Prime* (96) y *Superman* (96).
- **160 cartas (28,4%)** tenían al menos una cualidad en 100.
- **16 cartas** tenían las cinco cualidades en 80 o más.
- **30 cartas** eran outliers (|z| ≥ 2).
- **10 cartas** tenían alguna cualidad en 5 o menos.
- Suelo: *Agent Bob* (11), *Stormtrooper* (12), *Franklin Storm* (12), *Aquababy* (13), *Leech* (14).

### Formaciones

| Grupo | Cartas |
|---|---:|
| Marvel · Héroe | 175 |
| Otros · Héroe | 102 |
| DC · Héroe | 91 |
| Marvel · Villano | 88 |
| DC · Villano | 54 |
| Otros · Villano | 23 |
| Marvel · Neutral | 12 |
| DC · Neutral | 12 |
| Otros · Neutral | 6 |

Los grupos de héroes y villanos permiten planificar la formación. Los neutrales (6-12 cartas) no: con 12 cartas en un mazo de 30, la probabilidad de una mano de 5 del grupo es ~0,03% por combate. En la práctica, el +5 neutral casi nunca existe.

## Estado y pendientes

### Hecho

- Escala común en las 563 cartas (media 52 / desviación 18).
- Pase de forma: sin cubretodos, sin suelos por debajo de 25, sin picos por debajo de 65, cobertura máxima 3.
- Rareza congelada y respetada por app y servidor.
- IA con punto medio 52 (antes 47).
- Libro regenerado con las tres etapas y hoja Resumen con roles finales.
- **Habilidades**: las cinco están implementadas y verificadas (`npm run abilities:check`).
- **Tipos temáticos**: capa opcional, apagada por defecto, con mapa manual, heurística y auditoría de cobertura.
- **Ficha de tipos**: `balance/fichas.json` da al simulador el mismo contexto que ve la app (nombre real, ocupación, afiliación y alias).

### Habilidades

Cinco habilidades en **17 cartas**, no en todo el catálogo: **Sabotaje, Muro, Ráfaga, Líder y Ancla**. Cada carta paga la habilidad con stats: todas están por debajo de la mediana del catálogo (261 de total) y sirven de presupuesto. El diseño completo, con el roster y el margen de cada carta, vive en `habilidades.md`.

| Habilidad | Eje | Efecto |
|---|---|---|
| Sabotaje | Control | −2 a los dos duelos adyacentes del rival; no puede ganar el suyo. No se acumula. |
| Muro | Defensa | Su duelo no puede perderse: una derrota queda en empate. |
| Ráfaga | Pico | +2 en su duelo; +5 si la cualidad es VEL. |
| Líder | Apoyo | +1 a los dos duelos adyacentes de su dueño. No se acumula. |
| Ancla | Resistencia | +6 en su duelo, ignora Sabotaje y gana los empates. |

Orden de resolución real (`resolveCombat`): stat base → formación (+5) → buffs propios (Ráfaga, Ancla, Líder) → debuffs rivales (Sabotaje) → clamp 0-100 → comparar → conversiones (Sabotaje no gana; Muro salva derrota; Ancla gana empate).

Constantes en `src/game/abilities.ts`: `SABOTAJE_PENALTY = 2`, `RAFAGA_BONUS = 2`, `RAFAGA_SPEED_BONUS = 5`, `LIDER_BONUS = 1`, `ANCLA_BONUS = 6`. El roster vive en `src/data/heroAbilities.ts` indexado por ID, así que no hay migración ni columna nueva.

### Rareza

Recalcular o desacoplar cuando los valores estén estables. La rareza no debe ser una consecuencia automática de la media.

### Formaciones y economía

Decidir si el +5 de formación escala, y ajustar sobres, duplicados y recompensas. Los reembolsos actuales son SSR 10, SR 5, común 3.

## Flujo de trabajo

1. Mira la hoja **Valores** y elige un lote de 5-10 cartas; revisa actual → normalizado → final, rol y acción.
2. En **Valores** y **Cartas**, marca decisión y escribe el motivo.
3. Anota el cambio en **Cambios** (antes/después y simulación previa).
4. Simula con el mismo escenario antes y después. Registra la corrida en **Simulaciones**.
5. Aplica el lote en `src/data/balanceOverrides.ts` (manda sobre la línea base), vuelve a sembrar y despliega.
6. Repite. Si el winrate se sale de la banda, revierte el lote completo.

Banda sana IA vs IA: **45-55%** de victorias. Fuera de **40-60%** hay un problema estructural, no una carta concreta.

### Fases

- **Fase 0 · Instrumentar**: libro + línea base. Hecho.
- **Fase 1 · Escala común**: normalización a media 52 / desviación 18. Hecho.
- **Fase 2 · Forma**: cubretodos, cobertura, nicho y suelo. Hecho.
- **Fase 3 · Habilidades**: 5 habilidades en 17 cartas, pagadas con stats. Hecho.
- **Fase 4 · Rareza**: recalcular o desacoplar con valores estables. Pendiente.
- **Fase 5 · Formaciones y economía**: decidir si el +5 escala y ajustar sobres y duplicados. Pendiente.
- **Tipos temáticos**: capa opcional lista y auditada; falta decidir activación en producción, UI y persistencia.

## Cómo se aplica técnicamente

### Dos capas de override

Los stats vienen de Superhero API y se siembran en Neon. Para que un ajuste no se pierda al volver a sembrar, la fuente de verdad es código:

1. **`src/data/balanceBaseline.ts`** — generado por `npm run balance:baseline`. Contiene los stats finales de las 563 cartas. No se edita a mano.
2. **`src/data/balanceOverrides.ts`** — ajustes manuales por carta. Manda sobre la línea base.

```ts
// src/data/balanceOverrides.ts
export const BALANCE_OVERRIDES: BalanceOverrides = {
  644: { strength: 92, durability: 88 }, // Superman
};
```

Solo se escriben las cualidades que cambian; el resto se conserva. Los valores se redondean y se limitan a 0-100. La capa se aplica en todos los puntos de lectura:

- servidor: `normalizeRemoteHero`, `heroRowToApi`, el catálogo de sobres (`shop.ts`) y la validación de mazos (`me.ts`);
- app: normalización del catálogo (`api.ts`), cliente del backend y `CollectionProvider`;
- sembrado: `seed-catalog.ts` escribe ya los valores ajustados en Postgres;
- simulación: `npm run simulate` usa los overrides.

Aplicar dos veces el mismo valor no cambia nada, así que la doble aplicación (servidor + app) es segura. Tras cambiar overrides:

```bash
npm run balance:check  # valida IDs, cualidades, rangos y rareza congelada
npm run db:seed        # deja Postgres a juego
npm run simulate       # comprueba el efecto en el motor
STYLE=ai npm run simulate 300  # banda IA vs IA (debe quedar en 45-55%)
npm run balance:export # regenera el libro con los valores vigentes
```

Mientras no se despliegue el Worker, la app seguirá viendo los valores antiguos; el archivo es la fuente de verdad, pero hay que publicar para que llegue a producción.

## Sugerencias técnicas

### 1. Bonus de formación

Un +5 fijo vale un 12,5% extra en una carta de 40 y solo un 5,5% en una de 90. Favorece a las cartas bajas y premia la homogeneidad. Alternativas: +5% del valor, o +4 fijo con tope. Medir con el laboratorio de mazos antes de cambiar.

### 2. Rareza por percentil

Los umbrales fijos (96/80) dan un SSR muy pequeño y dependiente del dataset. Una regla por percentil (top 1% SSR, siguiente 8% SR) se mantiene estable si el catálogo crece. Si se cambia, ajustar también los reembolsos por duplicado (SSR 10, SR 5, común 3).

### 3. Simulación con catálogo completo

`npm run simulate` usa los 40 héroes semilla, no las 563 cartas. Para balance real conviene simular con el catálogo completo y comparar políticas de mazo: top-rated, aleatorio, equilibrado y formación. Así se ve si el problema es una carta o una estrategia.

### 4. Guardia de regresión

Guardar una captura de métricas por lote (`balance/snapshots/2026-12-01.json`) con media, outliers y winrate. Si un lote empeora la banda, se revierte sin discutir.

## Limitaciones

- Los stats son editoriales (Superhero API), no están diseñados para este juego.
- El libro conserva ediciones por ID, pero los registros de simulación/cambios tienen límite de filas (30 y 75).
- Las fórmulas del laboratorio de mazos se calculan al abrir en Excel o Google Sheets; un visor básico puede mostrarlas vacías.
- Si el `.xlsx` está abierto en Excel, el generador no puede reemplazarlo: escribe `heroes-balance.tmp.xlsx` y avisa.
- El `.xlsx` es binario: cada regeneración produce un diff grande en git. Es normal.
