# Hero Card Game — Beta 1.3

> **Estado: Beta 1.3 · Cuentas beta temporales.** Las cuentas se crean solo con usuario y contraseña, sin correo. Se guardan en **Neon Postgres** y se sirven desde una API propia en **Cloudflare Workers**. Las cuentas inactivas se eliminan automáticamente tras 7 días. La verificación por correo está implementada pero oculta hasta configurar un proveedor.

Juego de cartas de superhéroes para móvil, hecho con **Expo / React Native**. Cada partida enfrenta tu mazo contra la CPU en combates de cinco duelos de cualidades.

## Cómo se juega

- Cada combate reparte una **mano nueva de 5 héroes** a cada jugador.
- El tablero tiene **5 duelos**, cada uno con una cualidad distinta al azar: INT, FUE, VEL, RES o CBT.
- Los jugadores colocan **una carta por turno** en cualquier duelo libre.
- Al completar la mesa se revelan los duelos: gana quien tenga el valor más alto en la cualidad de ese duelo.
- Se lleva el combate quien gane **al menos 3 de los 5 duelos**. Si nadie llega a 3, el combate queda nulo.
- Si las **5 cartas colocadas** comparten editorial y alineación moral, cada carta recibe **+5 en todos los duelos**. Ese valor puede superar 100.
- Algunas cartas tienen una **habilidad** que se resuelve en el duelo: Sabotaje, Muro, Ráfaga, Líder o Ancla.
- Gana la partida quien alcance el objetivo de combates: **10** en la partida clásica o **3** en la rápida.

La cualidad **POD** existe en los datos y en la ficha de cada héroe, pero todavía no se juega. Está preparada para futuras versiones.

## Funcionalidad

- **Inicio**: collage de tu mazo, estado del mazo, récord de victorias/derrotas/tablas, saldo de tokens y accesos a partida clásica, rápida, compendio y reglas.
- **Mazo**: constructor de 30 héroes con cuotas de rareza (1 SSR, 9 SR y 20 comunes), suma de promedios del mazo, vaciado, relleno aleatorio, búsqueda y filtros por editorial, rareza, héroes propios y cartas en el mazo. Ordena por poder, por cualquiera de las cinco estadísticas o por nombre, y al repetir la opción invierte la dirección.
- **Tienda**: sobres de 1, 3, 5 y 10 (10, 20, 40 y 70 tokens). Cada sobre trae 5 héroes; los repetidos se convierten en tokens (SSR 10, SR 5, comunes 3). Incluye un tutorial discreto de dos pasos para cuentas nuevas.
- **Compendio**: catálogo completo de consulta con búsqueda por nombre/alias, filtros por editorial y orden por nombre, poder o cada estadística, con dirección conmutable. Los héroes que no tienes aparecen en gris y marcados como “No lo tienes”.
- **Ficha de héroe**: retrato, cualidades con barras animadas, biografía, aspecto, alias y gestión del mazo. Si hay token de la API oficial, la ficha se refresca contra ella.
- **Partida**: tablero de 5 duelos, revelado escalonado, resumen de combate y pantalla de resultado con revancha. Cada ronda ganada suma 5 tokens. Si las cinco cartas de una formación comparten editorial y alineación, reciben +5 por duelo.
- **Habilidades**: 17 cartas tienen una de cinco habilidades (Sabotaje, Muro, Ráfaga, Líder y Ancla). Se resuelven dentro del duelo, se anuncian en el resumen y se explican en las reglas.
- **Cuentas beta temporales**: registro y login con usuario y contraseña, sin correo. La cuenta se elimina automáticamente tras 7 días sin actividad. La verificación por correo queda en pausa y fuera de la interfaz.
- **Acceso con Google (web)**: backend y botón listos, ocultos hasta configurar el Client ID de Google.
- **Acceso con Discord (web)**: OAuth2 listo, oculto hasta configurar la aplicación de Discord.
- **Persistencia**: cuentas, colección, mazo, tokens, tutorial y récord se guardan en Neon. La caché del catálogo y el token de sesión se guardan en AsyncStorage.
- **Sin conexión**: incluye 40 héroes curados; el catálogo remoto se cachea y se refresca cada 24 h.

## Cuentas

En modo nube, cualquier usuario puede crear una **cuenta beta temporal** desde la pantalla de acceso con usuario y contraseña. No se pide correo. Cada cuenta nueva empieza con **50 tokens** y el tutorial pide comprar **1 sobre** y el **pack de 5**.

Las cuentas beta que pasan **7 días sin actividad** se eliminan automáticamente, junto con su colección, mazos, tokens y récord. Las cuentas con **correo verificado** quedan excluidas de esa purga. La app avisa de la política beta en la pantalla de acceso y en el inicio.

Si arrancas la app sin `EXPO_PUBLIC_API_URL`, vuelve al modo local de demostración y crea las cuentas `coleccion` / `coleccion123` y `novato` / `novato123`.

## Estado de la versión

- **Beta 1.3**: cuentas beta temporales sin correo, con purga automática a los 7 días.
- **Backend**: Cloudflare Worker con Hono + Neon Postgres (Drizzle + Hyperdrive). Economía autoritativa: sobres, tokens y recompensas se calculan en el servidor.
- **Credenciales**: bcrypt en Postgres y sesiones opacas con expiración.
- **Correo**: flujo de verificación/reset implementado en el backend, oculto en la app hasta configurar Resend.
- **Offline**: el catálogo y el token de sesión se cachean en el dispositivo; sin red se usan los 40 héroes semilla.
- **Cloudflare Pages**: web desplegada en https://hero-card-game.pages.dev, conectada al Worker https://heroes-api.heroes-server.workers.dev.

## Cómo iniciar

Requisitos: **Node.js 22.20 o superior** (Expo pide 22.13 y las herramientas de Neon piden 22.20) y npm.

```bash
git clone https://github.com/Simon-Barrios-DiS/hero-card-game.git
cd hero-card-game
npm install
npm --prefix server install
```

### Backend (Neon + Worker)

El proyecto está vinculado a Neon con `neon.ts`. Para traer las variables y preparar la base:

```bash
neon login
neon deploy          # aplica neon.ts y escribe .env.local
npm run db:migrate   # migraciones sobre la conexión DIRECTA
npm run db:seed      # catálogo de héroes
```

Después, en dos terminales:

```bash
npm run server:dev   # Worker en http://localhost:8787
npm run web          # Expo Web en http://localhost:8081
```

`server:dev` lee `.env.local` y configura Hyperdrive local automáticamente; no hace falta pegar la cadena en `wrangler.jsonc`. Para desplegar el Worker se necesita `npx wrangler login` y crear la configuración de Hyperdrive (ver `server/README.md`).

Si no hay backend configurado, la app arranca en **modo local de demostración** con las cuentas `coleccion` / `coleccion123` y `novato` / `novato123`.

Para móvil:

```bash
npm run start        # Expo; escanea el QR con Expo Go o elige plataforma
npm run android      # emulador o dispositivo Android
npm run ios          # simulador iOS (macOS)
```

### Variables de entorno

```env
# .env.local (lo escribe neon deploy)
DATABASE_URL=postgresql://...
DATABASE_URL_UNPOOLED=postgresql://...
EXPO_PUBLIC_API_URL=http://localhost:8787
EXPO_PUBLIC_GOOGLE_CLIENT_ID=
EXPO_PUBLIC_DISCORD_CLIENT_ID=

# Opcional, token de la API oficial de Superhero API
EXPO_PUBLIC_SUPERHERO_API_TOKEN=tu_token
```

El Worker usa además:

```env
AUTH_CODE_PEPPER=...        # secreto HMAC para códigos de correo
RESEND_API_KEY=...          # opcional; sin esto el correo queda en outbox
EMAIL_FROM=Heroes <no-reply@tudominio.com>
PUBLIC_APP_URL=https://hero-card-game.pages.dev
```

Genera el pepper con `npm --prefix server run email:secrets`. Para entrega real de correos configura `RESEND_API_KEY` y `EMAIL_FROM` como secretos del Worker.

Sin `EXPO_PUBLIC_API_URL`, la app usa el modo local. Sin el token de Superhero API, usa el catálogo público y los retratos del CDN.

## Scripts

```bash
npm run typecheck      # TypeScript en modo estricto
npm run lint           # ESLint de Expo
npm run build          # export web a dist/
npm run simulate       # 250 partidas automáticas del motor y la IA
npm run sim            # simulador rápido con el catálogo completo y presets de mazo
npm run abilities:check    # valida las cinco habilidades y la formación
npm run abilities:simulate # mide activaciones y mazos con/sin habilidad
npm run balance:export # libro de balance de cartas (xlsx + csv)
npm run balance:check  # valida la capa de stats y la rareza congelada
npm run balance:fichas # snapshot de ficha (ocupación, grupo, alias) para los tipos
npm run types:audit    # cobertura de tipos temáticos con ficha completa
npm run server:dev     # Worker local
npm run server:deploy  # Worker a Cloudflare
npm run db:migrate     # migraciones
npm run db:seed        # catálogo
npm run pages:publish  # build de producción + deploy a Pages
npm run deploy:all     # Worker + Pages
```

`npm run simulate` comprueba invariantes del motor (manos, colocaciones, revelados, marcadores y objetivo) e imprime el balance actual. `npm run sim` juega con las 563 cartas y presets (`control`, `abilities5`, `abilities17`, `top`, `random`, `custom`), y admite `--types` para medir la capa de tipos.

## Balance de cartas

`npm run balance:export` lee el espejo público de Superhero API (`akabab.github.io/superhero-api`), no el Worker ni Postgres, y genera:

- `balance/heroes-balance.xlsx`: 9 hojas con las 563 cartas, percentiles, outliers, dashboard del catálogo, análisis de formaciones, laboratorio de mazos, registro de simulaciones y changelog.
- `balance/cartas.csv`: la misma tabla para Excel, Sheets o scripts.

`npm run balance:fichas` guarda en `balance/fichas.json` el nombre real, la ocupación, la afiliación y los alias de cada carta. Ese snapshot da al simulador el mismo contexto que usa la app para clasificar tipos, sin depender de la red.

Las columnas amarillas del libro son editables (evaluación, decisión, prioridad, notas y valores propuestos). Regenerar conserva esos datos y los registros. La metodología, el diagnóstico inicial, las habilidades y las fases están en [`balance/README.md`](balance/README.md).

Los ajustes definitivos se escriben en `src/data/balanceOverrides.ts`, la fuente de verdad del balance. Esa capa se aplica al normalizar el catálogo en la app, en las lecturas del Worker (catálogo, sobres y mazos), al sembrar Postgres y en las simulaciones, así que un `db:seed` no pisa los cambios.

## Despliegue

| Servicio | URL |
| --- | --- |
| Web (Cloudflare Pages) | https://hero-card-game.pages.dev |
| API (Cloudflare Worker) | https://heroes-api.heroes-server.workers.dev |
| Base de datos | Neon Postgres (`production` / `neondb`) |

```bash
npm run pages:publish   # build con EXPO_PUBLIC_API_URL de producción + deploy
npm run server:deploy   # Worker
npm run deploy:all      # ambos
```

El build de Pages usa `build:pages`, que fuerza `EXPO_PUBLIC_API_URL` al Worker de producción. El `wrangler.jsonc` del servidor restringe CORS a `https://hero-card-game.pages.dev` y `http://localhost:8081`.

## Estructura

```
src/
  app/                 Rutas de Expo Router
    (tabs)/            Inicio, mazo, tienda y compendio
    battle.tsx         Partida
    hero/[id].tsx      Ficha de héroe
  components/          Tarjetas, tablero, resumen y UI base
  data/                Catálogo semilla, cliente de API y persistencia
  game/                Motor puro, IA, configuración, rarezas, sobres y tipos
  hooks/useMatch.ts    Orquestación de turnos y animaciones
  providers/           Autenticación, colección, mazo, tienda y récord
  theme/               Colores, tipografías y sombras
server/                API autoritativa (Cloudflare Worker + Drizzle)
  src/routes/          auth, me, catalog, shop, matches
  src/lib/             economía, bcrypt, sesiones, rate limit
  migrations/          SQL versionado
  scripts/             seed, smoke test, estadísticas
neon.ts                Servicios y política de ramas de Neon
.agents/skills/        Skills de Neon instalados
scripts/               Simulación y generación del catálogo semilla
balance/               Libro de balance (xlsx/csv) y metodología
```

El motor (`src/game`) no depende de React: recibe estado y devuelve estado nuevo, lo que permite simular partidas, testear y añadir más adelante un modo local para dos jugadores.

## Datos y atribución

- Catálogo y retratos: [Superhero API](https://superheroapi.com/) · espejo público [akabab/superhero-api](https://github.com/akabab/superhero-api).
- Los retratos se sirven desde jsDelivr. La API oficial no ofrece actualmente imágenes estables, así que se conserva siempre el retrato del catálogo.
- Los 40 héroes semilla están normalizados (editorial y alineación) para que el juego sea legible sin conexión.

## Balance y siguientes pasos

La funcionalidad de la beta está cerrada y el pase de valores ya está aplicado a las 563 cartas. El balance se sigue midiendo con simulaciones y se lleva en `balance/heroes-balance.xlsx` (ver [`balance/README.md`](balance/README.md)).

Ya implementado:

- **Stats** normalizados a una escala común y pasados por las reglas de forma.
- **Cinco habilidades** (Sabotaje, Muro, Ráfaga, Líder y Ancla) en 17 cartas, pagadas con stats y verificadas por `npm run abilities:check`.
- **Tipos temáticos** como capa opcional apagada por defecto, con mapa manual, heurística y auditoría de cobertura (`npm run types:audit`).

Ideas previstas:

- **Mejor balance**: ajustar IA, mazos y recompensas con simulaciones.
- **Activar los tipos** en producción: decidir UI y persistencia en servidor/DB.
- **Chat de texto en partida**: mensajes entre jugadores durante el duelo.
- **Mercado de cartas**: intercambio y compraventa entre cuentas.
- **Cartas brillantes (shinies)**: variantes con efectos visuales especiales.
- **Cuentas con correo verificado**: el backend ya lo soporta; falta configurar el proveedor y volver a mostrar la UI.
- Validación de partidas por replay determinista en el servidor.
- Modo local por turnos para dos jugadores.
- Activar la cualidad POD y añadir nuevas cualidades.
- Efectos especiales por héroe y sinergias de equipo.
