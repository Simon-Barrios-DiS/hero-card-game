# Balance de cartas

Herramientas para evaluar y ajustar las 563 cartas sin perder el hilo. El libro no cambia el juego: es un taller de análisis y propuestas. Los cambios se aplican después, en lotes pequeños.

## Archivos

| Archivo | Qué es |
|---|---|
| `heroes-balance.xlsx` | Libro de trabajo con 8 hojas: Instrucciones, Cartas, Resumen, Formaciones, Mazos, Simulaciones, Cambios y una hoja oculta de datos. |
| `cartas.csv` | La misma tabla de cartas en CSV (`;`, UTF-8 con BOM) para abrir en Excel, Sheets o analizarla con scripts. |
| `../scripts/balance-export.ts` | Generador. Lee el catálogo del Worker y reescribe ambos archivos. |

```bash
npm run balance:export
# contra el servidor local:
# API_URL=http://localhost:8787 npm run balance:export
```

Regenerar **conserva** las evaluaciones, propuestas, notas, simulaciones y cambios: se leen del libro anterior por ID de carta. Aun así, guarda una copia antes de un cambio grande.

## Las hojas

- **Instrucciones**: metodología, reglas del juego que afectan al balance y plan por fases.
- **Cartas**: las 563 cartas ordenadas por media. Incluye percentil, z-score, estado y columnas editables (evaluación, decisión, prioridad, notas y valores propuestos).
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

## Primer lote recomendado

No toques 563 cartas. Empieza por estos cinco frentes, en este orden:

1. **Entidades cósmicas**: decidir si *Man of Miracles* y *One-Above-All* son cartas especiales (no jugables en mazo normal) o si se normalizan a 92-96. Tener dos cartas perfectas distorsiona el SSR y el mercado.
2. **Tamaño del pool SSR**: 6 cartas para 1 hueco de mazo hace que casi todos los mazos repitan. Bajar el umbral a 94 daría 11; a 92, 18. Alternativa: lista curada de “legendarias”.
3. **Asimetría de cualidades**: decidir si se acepta (FUE/VEL son “stats de especialista”) o se normaliza por percentil. Si se acepta, hay que calibrar la IA por cualidad.
4. **Formaciones neutrales**: o se añaden cartas neutrales, o se acepta que neutral es sabor y no arquetipo.
5. **Cartas injugables**: las 10 con alguna cualidad ≤ 5. O se les da un nicho (por ejemplo, velocidad extrema) o se quedan como relleno común.

## Flujo de trabajo

1. Mira el **Resumen** y elige un lote de 5-10 cartas.
2. En **Cartas**, marca evaluación, decisión, prioridad y escribe el motivo. Rellena los valores propuestos.
3. Anota el cambio en **Cambios** (antes/después y simulación previa).
4. Simula con el mismo escenario antes y después. Registra la corrida en **Simulaciones**.
5. Aplica el lote en `src/data/balanceOverrides.ts`, vuelve a sembrar y despliega.
6. Repite. Si el winrate se sale de la banda, revierte el lote completo.

Banda sana IA vs IA: **45-55%** de victorias. Fuera de **40-60%** hay un problema estructural, no una carta concreta.

### Fases

- **Fase 0 · Instrumentar**: libro + línea base. Sin cambios.
- **Fase 1 · Outliers**: techos en 100, |z| ≥ 2 y suelos ≤ 5. Ajustes de ±3 a ±8.
- **Fase 2 · Arquetipos**: especialistas con identidad y cartas planas que no sean siempre mejores.
- **Fase 3 · Formaciones**: decidir si el +5 escala y si los grupos minoritarios necesitan cartas.
- **Fase 4 · Economía**: sobres, duplicados y recompensas, solo con el combate ya estable.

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
