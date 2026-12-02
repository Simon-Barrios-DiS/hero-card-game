# Balance de cartas

Herramientas para evaluar y ajustar las 563 cartas sin perder el hilo. El libro no cambia el juego: es un taller de análisis y propuestas. Los cambios se aplican después, en lotes pequeños.

## Archivos

| Archivo | Qué es |
|---|---|
| `heroes-balance.xlsx` | Libro de trabajo con 9 hojas: Instrucciones, Cartas, Valores, Resumen, Formaciones, Mazos, Simulaciones, Cambios y una hoja oculta de datos. |
| `cartas.csv` | La misma tabla de cartas en CSV (`;`, UTF-8 con BOM) para abrir en Excel, Sheets o analizarla con scripts. |
| `valores-preview.csv` | Laboratorio de valores: stats actuales vs. propuestos, rol, cobertura, banderas y acción sugerida por carta. |
| `../scripts/balance-export.ts` | Generador. Lee el catálogo del Worker y reescribe los tres archivos. |
| `../scripts/balance-values.ts` | Lógica pura de normalización, roles y banderas (sin efectos sobre el juego). |

```bash
npm run balance:export
# contra el servidor local:
# API_URL=http://localhost:8787 npm run balance:export
```

Regenerar **conserva** las evaluaciones, propuestas, notas, simulaciones y cambios: se leen del libro anterior por ID de carta. Aun así, guarda una copia antes de un cambio grande.

## Las hojas

- **Instrucciones**: metodología, reglas del juego que afectan al balance y plan por fases.
- **Cartas**: las 563 cartas ordenadas por media. Incluye percentil, z-score, estado y columnas editables (evaluación, decisión, prioridad, notas y valores propuestos).
- **Valores**: propuesta base sin aplicar. Normaliza cada cualidad a media 52 / desviación 18, compara actual vs. propuesto y añade rol, total, pico, suelo, rango, cobertura, banderas y acción sugerida. Decisión y Notas son editables.
- **Resumen**: indicadores, distribución por cualidad y rareza, grupos de formación, correlaciones, top/bottom y alertas.
- **Formaciones**: cartas por grupo (editorial + alineación) y probabilidad de robar una mano de 5 del mismo grupo.
- **Mazos**: laboratorio para pegar 30 nombres y validar medias, cuotas de rareza y formación.
- **Simulaciones**: registro de corridas con la línea base ya cargada.
- **Cambios**: changelog de ajustes con antes/después y resultado.

## Cómo leer una carta

La **media** (INT, FUE, VEL, RES, CBT) define la rareza y es el número que se muestra, pero **no decide los duelos**. Cada duelo compara una sola cualidad. Por eso importan más:

- **Suma**: cuánto aporta al conjunto de 5 duelos.
- **Rango** (máx − mín): cartas especialistas frente a cartas planas.
- **Percentil / z-score**: posición real dentro del catálogo, no solo el número.
- **Grupo**: si puede entrar en una formación.

Ejemplo: dos cartas con media 70 no son equivalentes. `100/60/60/60/60` es una especialista que gana su duelo y pierde los otros; `70/70/70/70/70` es consistente. Ninguna es estrictamente mejor: depende de las cualidades que salgan y de cómo se coloque.

## Diagnóstico inicial (30 nov 2026)

Catálogo: **563 cartas**. Media global: **53,44**. Rareza actual: **6 SSR**, **42 SR**, **515 comunes**.

### Cualidades

| Cualidad | Media | Desv. típica | Lectura |
|---|---:|---:|---|
| Inteligencia | 64,5 | 20,0 | Alta y concentrada: casi todo el mundo tiene INT decente. |
| Combate | 61,6 | 23,4 | Alta; poca discriminación entre cartas. |
| Resistencia | 59,0 | 30,1 | Media-alta y muy dispersa. |
| Fuerza | 41,9 | 33,2 | Baja y extremadamente dispersa: los pocos con FUE alta dominan. |
| Velocidad | 40,2 | 24,5 | La más baja del catálogo. |

Correlaciones destacadas: FUE–RES **0,68**, FUE–VEL **0,50**, VEL–RES **0,48**. Los perfiles “brutos” van juntos; INT y CBT son más independientes.

Consecuencia: un duelo de INT o CBT lo gana casi cualquiera con una carta normal; un duelo de FUE o VEL separa mucho más. Además, la IA usa un punto medio fijo de **47** para estimar probabilidades, pero la media real va de **40,2** (VEL) a **64,5** (INT). Eso sesga sus decisiones según la cualidad que salga.

### Extremos

- **6 SSR**, y dos son entidades cósmicas con todo a 100: *Man of Miracles* y *One-Above-All*. Los otros cuatro: *Beyonder* (97), *General Zod* (97), *Superboy-Prime* (96) y *Superman* (96).
- **160 cartas (28,4%)** tienen al menos una cualidad en 100. El techo no es raro.
- **16 cartas** tienen las cinco cualidades en 80 o más: perfiles planos y dominantes.
- **30 cartas** son outliers (|z| ≥ 2).
- **10 cartas** tienen alguna cualidad en 5 o menos.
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

## Pase de valores (propuesta, sin aplicar)

Las cinco cualidades no están en la misma escala: INT media 64,5 y FUE media 41,9. Un 80 en INT y un 80 en FUE no valen lo mismo. Eso hace que las habilidades planas (`-6`, `+10`) sean más fuertes en unas cualidades que en otras y que la IA compare peras con manzanas.

La propuesta es un **z-score por cualidad**: cada valor se mide en desviaciones respecto a la media de su propia cualidad y se recoloca en una escala común de **media 52 y desviación 18**. Es un pase mecánico y reversible, no un juicio carta por carta.

| Cualidad | Media actual | Desv. actual | Media propuesta | Desv. propuesta |
|---|---:|---:|---:|---:|
| Inteligencia | 64,5 | 20,0 | 52 | 18 |
| Fuerza | 41,9 | 33,2 | 52 | 18 |
| Velocidad | 40,2 | 24,5 | 52 | 18 |
| Resistencia | 59,0 | 30,1 | 52 | 18 |
| Combate | 61,6 | 23,4 | 52 | 18 |

La **rareza queda congelada** durante el pase: cada carta conserva su tier actual para no romper las cuotas 1 SSR / 9 SR / 20 comunes. La rareza se revisa después, con los valores ya estables.

### Qué cambia

| Métrica | Antes | Después |
|---|---:|---:|
| Total p10 / p50 / p90 | 156 / 260 / 389 | 189 / 259 / 340 |
| Cartas con las 5 cualidades ≥ 75 | 25 | 4 |
| Cartas con rango ≥ 50 | 354 | 57 |
| Cartas que cambian | — | 563 |

La normalización **comprime la cola alta** (el p90 baja de 389 a 340) y **sube el suelo** de las cartas flojas. No crea especialistas por sí sola: revela que muchos "especialistas" actuales lo eran solo porque su pico estaba en una cualidad inflada (RES/INT).

### Roles

Forma de la carta en la escala común:

| Rol | Regla | Antes | Después |
|---|---|---:|---:|
| Cubretodo | suelo ≥ 70 | 30 | 14 |
| Cristal | pico ≥ 90 y suelo ≤ 20 | 74 | 5 |
| Especialista | rango ≥ 40, pico ≥ 65 y cobertura ≤ 2 | 229 | 128 |
| Dual | cobertura ≥ 2 | 108 | 101 |
| Equilibrado | rango ≤ 20 y suelo ≥ 40 | 3 | 29 |
| Híbrido | resto (forma intermedia) | 119 | 286 |

Cobertura = cuántas cualidades llegan a 70. Nivel (bajo/medio/alto) se calcula por suma: < 220, 220-339, ≥ 340.

La normalización **no arregla los cubretodos**: Man of Miracles y One-Above-All siguen con suelo 77. Para eso hace falta el lote manual.

### Banderas y acciones

- **Cubretodo** (suelo ≥ 70), **Dominante** (suelo ≥ 75), **Sin debilidad** (suelo 60-69), **Pico bajo** (pico < 55), **Techo 100**, **Suelo 0**, **Cobertura total**, **Plano** (rango ≤ 15).
- **Acción**: recortar suelo, subir suelo, dar identidad, subir pico, convertir en soporte o mantener.

Con la propuesta actual: 14 cubretodos, 61 especialistas con suelo < 30, 84 cartas con pico < 55 y 89 con total < 200. Ese es el primer lote real.

## Plan de aplicación

Decisiones tomadas: normalizar las cinco cualidades, congelar la rareza durante el pase y empezar las habilidades con 5 en 12-20 cartas.

1. **Aplicar la escala común** (563 cartas) en `src/data/balanceOverrides.ts`. Es un cambio mecánico, no un juicio. Antes de aplicarlo, revisa la hoja **Valores** y marca las cartas que quieras ajustar a mano.
2. **Lote 1 · cubretodos**: los 14 con suelo ≥ 70. Objetivo: 1-2 picos de 90-100 y una debilidad real de 40-50; nunca las cinco ≥ 75.
3. **Lote 2 · especialistas**: los 61 con rango ≥ 40 y suelo < 30. Subir el suelo a 25-30 sin tocar el pico: siguen ganando su duelo, pero dejan de ser cartas muertas fuera de sitio.
4. **Lote 3 · pico bajo**: las 84 con pico < 55. O se les da un pico de 80-90, o se convierten en soportes con habilidad y stats bajos a propósito.
5. **Habilidades**: Sabotaje, Muro, Ráfaga, Líder y Ancla en 12-20 cartas. Cada habilidad se paga con stats (tier 1: 10-15 de total; tier 2: 20-30; tier 3: 35-45).
6. **Rareza**: recalcular o desacoplar cuando los valores estén estables. La rareza no debe ser una consecuencia automática de la media.

## Flujo de trabajo

1. Mira la hoja **Valores** y elige un lote de 5-10 cartas; revisa actual vs. propuesto, rol y acción.
2. En **Valores** y **Cartas**, marca decisión y escribe el motivo. Ajusta los valores propuestos si el pase automático no basta.
3. Anota el cambio en **Cambios** (antes/después y simulación previa).
4. Simula con el mismo escenario antes y después. Registra la corrida en **Simulaciones**.
5. Aplica el lote en `src/data/balanceOverrides.ts`, vuelve a sembrar y despliega.
6. Repite. Si el winrate se sale de la banda, revierte el lote completo.

Banda sana IA vs IA: **45-55%** de victorias. Fuera de **40-60%** hay un problema estructural, no una carta concreta.

### Fases

- **Fase 0 · Instrumentar**: libro + línea base. Sin cambios.
- **Fase 1 · Escala común**: normalizar las cinco cualidades a media 52 / desviación 18. Rareza congelada.
- **Fase 2 · Lote 1**: cubretodos y especialistas extremos. Ajustes de forma.
- **Fase 3 · Habilidades**: 5 habilidades en 12-20 cartas, pagadas con stats.
- **Fase 4 · Rareza**: recalcular o desacoplar con valores estables.
- **Fase 5 · Formaciones y economía**: decidir si el +5 escala y ajustar sobres y duplicados.

## Sugerencias técnicas

### 1. Capa de overrides (implementada)

Los stats vienen de Superhero API y se siembran en Neon. Para que un ajuste de balance no se pierda al volver a sembrar, la fuente de verdad es `src/data/balanceOverrides.ts`:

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
npm run balance:check  # valida IDs, cualidades y rangos 0-100
npm run db:seed        # opcional: deja Postgres a juego (recomendado)
npm run simulate       # comprueba el efecto en el motor
npm run balance:export # regenera el libro con los valores vigentes
```

Mientras no se despliegue el Worker, la app seguirá viendo los valores antiguos; el archivo es la fuente de verdad, pero hay que publicar para que llegue a producción.

### 2. Calibrar la IA por cualidad

`estimateWinProbability` usa `(value - 47) / 16` para las cinco cualidades. Con las medias reales (INT 64,5; VEL 40,2) la IA sobreestima INT y subestima VEL. Opciones:

- Usar media y desviación por cualidad del catálogo.
- Normalizar cada stat a percentil antes de comparar.
- O al menos, usar el midpoint real de cada cualidad.

### 3. Bonus de formación

Un +5 fijo vale un 12,5% extra en una carta de 40 y solo un 5,5% en una de 90. Favorece a las cartas bajas y premia la homogeneidad. Alternativas: +5% del valor, o +4 fijo con tope. Medir con el laboratorio de mazos antes de cambiar.

### 4. Rareza por percentil

Los umbrales fijos (96/80) dan un SSR muy pequeño y dependiente del dataset. Una regla por percentil (top 1% SSR, siguiente 8% SR) se mantiene estable si el catálogo crece. Si se cambia, ajustar también los reembolsos por duplicado (SSR 10, SR 5, común 3).

### 5. Simulación con catálogo completo

`npm run simulate` usa los 40 héroes semilla, no las 563 cartas. Para balance real conviene simular con el catálogo completo y comparar políticas de mazo: top-rated, aleatorio, equilibrado y formación. Así se ve si el problema es una carta o una estrategia.

### 6. Guardia de regresión

Guardar una captura de métricas por lote (`balance/snapshots/2026-12-01.json`) con media, outliers y winrate. Si un lote empeora la banda, se revierte sin discutir.

## Limitaciones

- Los stats son editoriales (Superhero API), no están diseñados para este juego.
- El libro conserva ediciones por ID, pero los registros de simulación/cambios tienen límite de filas (30 y 75).
- Las fórmulas del laboratorio de mazos se calculan al abrir en Excel o Google Sheets; un visor básico puede mostrarlas vacías.
- El `.xlsx` es binario: cada regeneración produce un diff grande en git. Es normal.
