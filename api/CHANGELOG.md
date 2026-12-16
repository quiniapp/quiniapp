# Changelog 

All notable changes to the API workspace are documented in this file.

## [Unreleased]

> **Despliegue (refresh con SHA-256, fase 1b):** sin migración. Las sesiones nuevas y las que rotan quedan con `sha256:` en `sessions.refresh_token_hash`, y una API anterior a este cambio solo sabe comparar bcrypt: si recibe el refresh de una de esas sesiones lo toma como reuso y **revoca todas las sesiones del usuario**. Por eso: 1) desplegar Railway y Render (backup, al que hoy el proxy manda también los POST cuando Railway tarda) con esta versión al mismo tiempo; si Render no puede actualizarse, poner `REFRESH_TOKEN_HASH=bcrypt` en Railway hasta que pueda (la API nueva lee los dos formatos). 2) Volver a una versión anterior desloguea a quien haya hecho refresh desde el deploy; para volver atrás sin eso, primero `REFRESH_TOKEN_HASH=bcrypt` y esperar 4 horas (el máximo de inactividad: para entonces toda sesión viva ya rotó a bcrypt o venció).

> **Orden de despliegue (cobros de grupo + selector de ediciones):** 1) `db push` de la migración `*_polla_group_edition_movements.sql` en develop/prod, 2) desplegar la API en Railway y en Render (backup), 3) recién después la web en Vercel. Por qué: la migración borra la `polla_liquidate_group_edition` de 7 argumentos y la API nueva lee `collections`/`payments`; una API vieja (zod no estricto) descartaría en silencio el `collection`/`payment` que manda la web nueva.

> **Despliegue (bloqueo de usuarios):** sin migración. Desplegar la API antes que la web: el botón Bloquear llama a una ruta nueva (`PUT /user/:id/disabled`) y una API vieja responde 404. La API nueva tiene que llegar a todas las instancias (Railway y Render), porque solo el middleware nuevo revisa `disabled`.

### Changed - 2026-12-15 (límites por usuario, no por IP)

- **`src/middlewares/rate-limit-key.ts`** (nuevo, `rateLimitKey`): clave de los límites de las rutas privadas y de sesión (refresh, validate, logout) de las dos apps. Si el pedido trae un token válido de su app (access, o refresh si no hay access) la clave es el usuario (`qa:<user_id>` / `polla:<polla_user_id>`); si no, la IP, con IPv6 agrupado por /56 (`ipKeyGenerator`). La API ve la IP del proveedor de internet del cliente: varias terminales de una agencia, o clientes detrás de la misma IP, compartían el cupo y se frenaban entre sí (privadas: 80 pedidos cada 10 s → +2 s cada uno; sesión: 15 cada 10 s → +3 s). Un token inventado no verifica y cuenta por IP. La clave se calcula una vez por pedido.
- **`src/middlewares/rate-limit.middleware.ts`**: `authSlowDown`, `authRateLimit`, `privateSlowDown` y `privateRateLimit` usan `rateLimitKey`. Login y públicas siguen por IP (protección contra fuerza bruta). Mismos umbrales y variables de entorno.
- Tests en `rate-limit-key.test.ts` (claves, tokens inventados, Polla vs QuiniApp, IPv6, y `express-slow-down` con dos usuarios de la misma IP). Probado contra la API local con el umbral en 3: el 4.º pedido de un usuario se demora 1,5 s y otro usuario de la misma IP no se frena.
- **Despliegue:** sin migración ni variables nuevas. Railway y Render con la misma versión.

### Added - 2026-12-11 (Cta Cte en un viaje, fase 7 del plan de rendimiento)

- **`GET /current-account?date=latest`** (`src/current-account/route/current-account.route.ts`): devuelve `{ date, currentAccount }` con la fecha más reciente del alcance del rol (la misma que `GET /latest-date`) y sus cuentas, con los mismos filtros de grupo. Sin cuentas corrientes: `{ date: null, currentAccount: [] }`. El front ya no espera `/latest-date` para pedir las cuentas. Aditivo: sin `date=latest` la respuesta no cambia, y `/latest-date` sigue.
- **`CurrentAccountController.getLatestCurrentAccountsHandler`**: arma esa respuesta con `getLatestCurrentAccountDateHandler` + `getAllCurrentAccountNetworkHandler`. Test: `src/current-account/controller/current-account.controller.latest.test.ts`.

### Changed - 2026-12-07 (refresh y login más rápidos, fase 1b del plan de rendimiento)

Revisión pendiente antes de mergear: toca el manejo del refresh token.

- **Hash del refresh token con SHA-256** (`helper/refresh-token-hash.ts`, nuevo; `src/auth/controller/auth.controller.ts`): `hashRefreshToken` guarda `sha256:<hex>` y `verifyRefreshTokenHash` compara en tiempo constante (`timingSafeEqual`). El refresh token es un JWT firmado (entropía alta, no se adivina), así que no necesita un hash lento: bcrypt costo 12 tardaba ~250 ms y el refresh hacía dos (comparar y volver a hashear), el login otros dos. Las sesiones con bcrypt (`$2…`) se verifican una vez con bcrypt y la rotación las pasa a SHA-256.
  - De paso se corrige un problema: bcrypt solo mira los primeros 72 bytes, y el refresh token mide bastante más. La comparación bcrypt casi no distinguía tokens del mismo usuario; SHA-256 compara el token entero. Hay un test que lo documenta.
  - `REFRESH_TOKEN_HASH=bcrypt` (`src/config/session.config.ts`) vuelve a escribir bcrypt; ver la nota de despliegue.
- **Login**: la sesión nace con un placeholder único `pending:<uuid>` en vez del bcrypt de un token provisorio (`pendingRefreshTokenHash`). La columna es `UNIQUE`: un hash sin sal del token provisorio de antes (mismo usuario, mismo segundo) habría chocado. El placeholder nunca verifica.
- **`AuthController.refreshToken`**:
  - Sesión y usuario se leen en paralelo; el usuario viene del cache del middleware (`userCache`) y se comprueba que sea el dueño de la sesión (`session.user_id === decoded.user_id`).
  - Rotación y extensión de la sesión en un solo UPDATE condicional por versión (`SessionRepository.rotateRefreshTokenIfCurrent`, `.eq('refresh_token_version', v).eq('is_active', true).select('session_id')`). Antes eran dos UPDATE sin condición: dos refresh con el mismo token pasaban los dos y el segundo pisaba el hash del primero. Ahora el que pierde recibe el mismo 401 que una versión vieja y la sesión sigue.
  - La auditoría no se espera. Los chequeos y su orden no cambian (sesión, vencimiento, versión, hash, bloqueo).
  - La respuesta de `POST /api/auth/refresh` suma `user` (con `organization_id`, como `/validate`) además de `success`. Es aditivo: la web lo va a usar en la fase 3 para no llamar a `/validate` después del refresh.
  - En local, contra la base: refresh en 20 ms; una sesión vieja con bcrypt, 218 ms la primera vez.
- **Cookie de pista** (`src/auth/route/auth.route.ts`): `qa_hint` en login y refresh, legible desde JS (sin `HttpOnly`), con el vencimiento del access token (epoch en ms) y la duración del refresh token. Se borra en logout y logout-all. No lleva ningún token. La va a leer el arranque de la web (fase 3). Las cookies de sesión se arman en `setSessionCookies` y `clearSessionCookies`.
- **Polla** (`src/polla/auth/controller/polla-auth.controller.ts`, `src/polla/auth/repository/polla-auth.repository.ts`, `src/polla/auth/route/polla-auth.route.ts`):
  - El refresh lee sesión y usuario en paralelo, comprueba el dueño de la sesión, y hace versión nueva y extensión en un UPDATE condicional (`rotateSession`; se borra `bumpTokenVersion`). Antes eran 4 viajes en serie.
  - Login: sesión nueva y reseteo de intentos fallidos en paralelo.
  - Cookie `polla_hint`, igual que `qa_hint`.
  - Sin cambios en un caso que ya existía: dos pestañas que hacen refresh casi a la vez. Si la segunda lee la sesión después de que la primera rotó, la toma como reuso y revoca la sesión. Solo el caso de lectura simultánea queda resuelto por el UPDATE condicional.
- Tests con `node:test`:
  - `helper/refresh-token-hash.test.ts`: formatos, bcrypt viejo, placeholder, 72 bytes.
  - `src/auth/controller/auth.controller.refresh.test.ts`: camino feliz, migración bcrypt→SHA-256, dos refresh a la vez, versión vieja, reuso, placeholder, bloqueado, JWT de otro usuario, vencida.
  - `src/polla/auth/controller/polla-auth.controller.refresh.test.ts`.

### Changed - 2026-12-07 (auth sin viajes extra a la base, fase 1a del plan de rendimiento)

- **Cache del usuario en el middleware de QuiniApp** (`src/session/cache/user.cache.ts`, `middlewares/auth.middleware.ts`): `isAuthenticated` ya no lee `users` en cada request. `userCache` guarda el usuario por `user_id` con relectura en segundo plano: hasta 5 s lo sirve de memoria, entre 5 y 30 s lo sirve y lo relee sin hacer esperar al request, y pasados 30 s espera a la base. Lecturas simultáneas comparten una consulta. Por qué: cada viaje a Supabase (São Paulo) desde Railway (US East) cuesta 200–350 ms y se pagaba en cada request autenticado.
  - **Invalidación**: los repositorios invalidan la entrada en cada escritura a `users` (`UserRepository.update`, `setDisabled`, `delete`, `deleteFailedUser`, `assignToGroup`, `removeFromGroup`; `AuthRepository.incrementFailedAttempts`, `resetFailedAttempts`, `lockAccount`, `unlockAccount`, `updateLoginMetadata`, `updatePassword`), y la baja de una organización (`OrganizationRepository.delete` y `softDelete`) vacía el cache entero. Una lectura que empezó antes de la escritura no vuelve a llenar el cache con el valor viejo.
  - **Bloqueo y bajas**: el chequeo de `disabled` sigue en cada request. En la misma instancia, bloquear, cambiar el rol o dar de baja vale desde el request siguiente. En otra instancia (el backup de Render) tarda como mucho 5 s más un request. Si falla la relectura en segundo plano (por ejemplo, el usuario se dio de baja), la entrada se descarta y el request siguiente espera a la base.
  - **`AuthRepository.getSessionUser`**: lee solo las columnas que usa `parseUser` más las obligatorias del tipo, sin `password_hash` ni los demás campos de contraseña, para que no queden en memoria. `getUserById` no cambia.
  - En un cache miss de la sesión, sesión y usuario se leen en paralelo.
  - Tests con `node:test`: `src/session/cache/user.cache.test.ts` (relectura en segundo plano, vencimiento, consultas compartidas, invalidación durante una lectura, errores, tope de entradas).
- **Middleware de Polla en paralelo** (`src/polla/middleware/polla-auth.middleware.ts`): sesión y usuario se leen con `Promise.all` (antes, uno detrás del otro), y la escritura de actividad de la sesión (`touchSession`, como mucho una por minuto) ya no se espera: si falla, se registra y la intenta el request siguiente. Ahorra uno o dos viajes a la base por request.

### Added - 2026-12-07 (compresión)

- **Compresión de respuestas** (`src/middlewares/compression.middleware.ts`, `src/index.ts`, dependencia nueva `compression` 1.8): brotli (calidad 4) o gzip según `Accept-Encoding`, desde 1 KB, después de CORS. Los server-sent events quedan afuera (hoy no hay ninguno). En local, la lista de usuarios de Polla pasa de 29.938 a 2.938 bytes. El proxy de Vercel ya descomprime y no reenvía `Content-Encoding`, así que no cambia nada para el navegador hasta el rewrite externo (fase 5). Tests: `src/middlewares/compression.middleware.test.ts`.

### Added - 2026-12-07 (Server-Timing, fase 0 del plan de rendimiento)

- **Cabecera `Server-Timing` en todas las respuestas** (`src/middlewares/server-timing.middleware.ts`, `src/index.ts`): `total` (desde que el request entra hasta que se escriben las cabeceras, incluye CORS, rate limit y body parsers) y `auth`, la duración de `isAuthenticated` / `isPollaAuthenticated`, medida envolviéndolos con `timed('auth', …)` sin tocarlos por dentro. Se ve en la pestaña Network del navegador (Timing) y separa el tiempo de la API del de la red y el proxy de Vercel. Solo lleva duraciones, ningún dato del request. Por qué: es la línea de base para medir el cache de usuario y el refresh sin bcrypt de la fase 1.
  - Se engancha a `res.writeHead`, por donde pasa toda respuesta (también `res.end()` sin cabeceras previas); Node mezcla la cabecera con las que reciba `writeHead`.
  - Tests con `node:test` (`npx tsx --test src/middlewares/server-timing.middleware.test.ts`): formato, respuesta sin `writeHead` explícito, cabeceras pasadas a `writeHead`, middleware async y middleware que falla.

### Fixed - 2026-12-06 (revisión final del bloqueo de usuarios)

- **Crear usuarios** (`POST /api/private/user`, `newUserhandler`): ahora llama a `assertCanAssignUserType`, así que nadie crea un usuario de su mismo nivel o superior (un SUPERADMIN ya no crea CAPITALIST/SUPERADMIN, un CAPITALIST no crea otro CAPITALIST; el rechazo del tipo OWNER queda cubierto). Cierra el camino paralelo al escalamiento por `PUT /:id`.
- **Target inexistente o id inválido** (`UserController.getManageableTarget`): un id que no existe o no es un uuid responde 404 `Usuario no encontrado` en `PUT /:id`, `PUT /:id/disabled` y blanqueo de contraseña, en vez de 500. `UserRepository.getByIdWithoutOrgRestriction` conserva el `code` del error de la base y `isUserNotFoundError` (`src/user/helper/user-not-found.ts`, con test) reconoce `PGRST116` y `22P02`; cualquier otro error se propaga igual.
- **Bloquear revoca siempre** (`UserController.setDisabled`): las sesiones se revocan y expiran siempre que `disabled === true`, no solo al pasar de activo a bloqueado (idempotente). Por qué: si la revocación fallaba después del UPDATE, el reintento no la repetía y al desbloquear esas sesiones viejas volvían a valer.

### Added - 2026-12-06 (bloqueo de usuarios)

- **`PUT /api/private/user/:id/disabled`** (`src/user/route/user.route.ts`, antes de `PUT /:id`), body `{ disabled: boolean }` validado con `setUserDisabledSchema` (`helper/schemas/user.schema.ts`); responde `{ data: { user } }`. `UserController.setDisabled(actor, targetUserId, disabled)` resuelve al target con `getManageableTarget` (misma regla de jerarquía, red y grupo que el blanqueo y la edición), actualiza solo `disabled` y `edited_at` (`UserRepository.setDisabled`) y, siempre que `disabled` sea `true` (también si ya estaba bloqueado, así un reintento completa una revocación que falló), lee los `session_id` del `sessionCache`, revoca todas sus sesiones con `revoked_reason = 'user_blocked'` y las corta en memoria y SSE con `expireCachedSessions`. Audita `user_blocked` / `user_unblocked` con `admin_user_id`, `admin_user_type` y `target_user_type`.
- **Login**: si el usuario está bloqueado y la contraseña es correcta, responde 403 `Tu usuario está bloqueado. Consultá con tu administrador.` y audita `login_blocked_user`; con contraseña incorrecta o usuario inexistente sigue el mensaje genérico (no se revela el bloqueo). `AuthRepository.getDisabledUserByUsername` solo se consulta en la rama de usuario no encontrado (`getUserByUsername` sigue filtrando `disabled = false`), con `limit(1).maybeSingle()`.
- **Refresh y `isAuthenticated`**: si el usuario está bloqueado, el refresh revoca la sesión (`user_blocked`), la saca de memoria y responde 401; el middleware `isAuthenticated` (`middlewares/auth.middleware.ts`) también rechaza con 401 al usuario bloqueado leído de la base. Por qué: así el corte vale en todas las instancias de la API, aunque otra instancia todavía tenga la sesión en su cache en memoria.

### Security - 2026-12-06

- **Edición de usuarios con lista blanca y jerarquía** (`PUT /api/private/user/:id`, `src/user/route/user.route.ts`): antes el handler guardaba `req.body.updateUser` sin filtrar (`update({ ...payload })`) y solo bloqueaba a CASHIER, así que un ADMIN podía cambiarse el `user_type` a CAPITALIST, editar a un SUPERADMIN o pisar `password_hash`, `organization_id`, `disabled` o `locked_until`. Ahora el body pasa por `updateUserSchema` (`helper/schemas/user.schema.ts`), que descarta toda clave fuera de la lista blanca, y el target se resuelve con `UserController.getManageableTarget`. Si viene `user_type`, `assertCanAssignUserType` (`user-permissions.ts`) exige que sea de jerarquía estrictamente menor a la del actor. Cambios de comportamiento: un ADMIN ya no edita a un SUPERADMIN ni a otro usuario de igual o mayor nivel; nadie se edita a sí mismo por esta ruta; un SUPERADMIN/ADMIN asignado a un grupo solo edita usuarios de su grupo; un target de otra org responde 403. `controller.update` recibe `target.organization_id`. `UserController.update` y `UserRepository.update` tipan el payload sin `user_id` (el id sale de la URL). Los campos fuera de la lista (p. ej. `disabled`, que manda la web) se ignoran en silencio. `phone` acepta número o string de dígitos (`''` pasa a `null`) porque así lo manda el modal; `username: null` (cajeros STREET) se toma como "sin cambio". **El grupo ya no se cambia por acá**: `group_id` se acepta solo si es igual al actual (se descarta del UPDATE) y si es distinto responde 403 (`El grupo se cambia desde la sección Grupos`, `assertGroupUnchanged` en `user-permissions.ts`); mover usuarios entre grupos sigue siendo `/assign-to-group` y `/remove-from-group`, que validan quién puede mover a quién. Antes cualquier ADMIN/SUPERADMIN podía mandar un `group_id` arbitrario (incluso de otra organización).

### Changed - 2026-12-06

- **Regla de "quién gestiona a quién" compartida** (`src/user/helper/user-permissions.ts`, tests en `user-permissions.test.ts`): `assertCanManageUser(actor, target, actorNetworkOrgIds)` es pura y tira `ForbiddenError`. Nadie se gestiona a sí mismo; el actor tiene que estar estrictamente más arriba en la jerarquía (`canManageUserType`); OWNER gestiona CAPITALIST de cualquier org y el resto solo de su org; CAPITALIST, usuarios de su red (org + descendientes); SUPERADMIN y ADMIN, solo de su org; CASHIER, nunca. `UserController.getManageableTarget(actor, targetUserId)` busca al target sin restricción de org, consulta la red solo si el actor es CAPITALIST y aplica la regla. Por qué: la van a reutilizar el bloqueo de usuarios y la edición de usuarios.
- **`UserController.resetPassword` usa `getManageableTarget`**: la generación, validación y hash de la contraseña, la revocación de sesiones y la auditoría no cambian. Cambios de comportamiento: para SUPERADMIN/ADMIN, un target de otra org ahora responde 403 en vez de 500 (antes el repositorio tiraba un `Error` común al buscarlo con restricción de org); los usuarios dados de baja (`deleted_at`) ya no se pueden blanquear para SUPERADMIN/ADMIN (antes `getById` no filtraba `deleted_at`); los mensajes de 403 pasan a ser los de la regla compartida. Blanquearse a uno mismo ya estaba denegado por el chequeo de mismo nivel.
- **Alcance por grupo**: un SUPERADMIN/ADMIN asignado a un grupo (`group_id` distinto de su `organization_id`) solo gestiona usuarios de ese mismo grupo (`Solo podés gestionar usuarios de tu grupo`); antes podía gestionar a cualquier usuario de la org raíz, aunque su lista solo mostrara su grupo. Sin grupo, nada cambia. OWNER y CAPITALIST no se limitan por grupo. `resetPassword` recibe ahora `adminGroupId` (después de `adminOrgId`) y `getManageableTarget` exige `group_id` en el actor.

### Fixed - 2026-12-06 (borrar organización)

- **RPC `soft_delete_organization(p_org_id uuid) RETURNS uuid[]`** (`supabase/migrations/20261206202125_soft_delete_organization.sql`, tests en `supabase/tests/database/300_soft_delete_organization.test.sql`). Por qué: borrar una organización con `hard_delete_organization` pasa el tope de 8 s. En local, sobre una org con 20 usuarios y 500 mil apuestas, la RPC vieja tardó 6,3 s. El rol `authenticator` de PostgREST tiene `statement_timeout=8s`, y en prod `bets_archive` tiene 3,3 M de filas (1 GB). La causa son las FK `SET NULL` de `bets` y `bets_archive`: escanean las tablas porque sus índices por `user_id`/`schedule_id` son parciales. La baja lógica imita a Polla y no toca `bets`, `bets_archive`, `tickets` ni `tickets_archive`: marca `deleted_at` en la org y sus sub-organizaciones, da de baja a sus usuarios, y revoca sus sesiones con `revoked_reason = 'organization_deleted'` (devuelve los `session_id` revocados). Los miembros de otro alcance que estaban en un grupo borrado vuelven a `group_id = organization_id`. Si la org no existe o ya está borrada, levanta `P0002` ("Organización no encontrada"). Solo `service_role` puede ejecutarla. Medido en local sobre la misma org: 12 ms.
- **`hard_delete_organization` queda solo para el rollback**: ya no la usa el flujo de borrado.
- **La API borra con baja lógica y corta las sesiones en memoria**: `OrganizationRepository.softDelete(id)` (`organization.repository.ts`) llama a `soft_delete_organization`, rechaza la org por defecto con `ForbiddenError` y devuelve los `session_id` revocados. `OrganizationController.delete` los pasa a `expireCachedSessions` (nuevo `src/session/helper/expire-cached-sessions.ts`, con tests), que limpia `sessionCache` y `activityCache` y avisa por SSE; `AuthController.logoutSession` (logout de todas las sesiones) usa el mismo helper. `repository.delete` (físico) no cambia: lo siguen usando los rollbacks de `create` y `createSubOrganization`.
- **Borrar una org ya borrada responde 404** (`NotFoundError`, `P0002` de la RPC). El `deleteHandler` ahora responde con el `statusCode`/`errorCode` de cualquier `AppError`, y los demás errores muestran el mensaje real en vez de "Unknown error".
- **Borrar una org invalida la caché `org:<id>:network-ids` de todas las orgs** (`invalidateAllOrgNetworkIds` en `src/cache/cacheInvalidation.ts`, llamada desde `OrganizationController.delete`): sin esto, los totales de red de la org padre seguían incluyendo al grupo borrado hasta 10 min. El 404 de org inexistente o ya borrada ahora dice "Organización no encontrada" y el `deleteHandler` responde `{ error: { code, message } }`.
- **Orden de despliegue:** 1) `db push` de la migración, 2) recién después desplegar la API que llama a `soft_delete_organization`.

### Fixed - 2026-11-26 (backup de Render: `tsx: not found`)

- **`tsx` pasa de `devDependencies` a `dependencies`** (`api/package.json`; en `package-lock.json` solo cambian las marcas `"dev": true` de `tsx`, `esbuild`, `get-tsconfig` y sus binarios por plataforma). Por qué: el servicio de Render corre con `NODE_ENV=production`, y así `npm install` no instala las devDependencies. Los 6 deploys de Render desde el 2026-11-22 (#575 a #600) fallaron con `sh: 1: tsx: not found` (exit 127). Antes andaba solo porque `tsx` venía del cache de build de Render, y el cambio del lockfile de #575 lo sacó. El backup seguía sirviendo el deploy del 2026-11-21 (#571). `tsx` es el runtime de producción (`start` y `dev`), así que va como dependencia. En Railway no cambia nada: Railpack ya instala las devDependencies.
- **`engines.node: "26.x"` en `api/package.json`**: Render lee la versión de Node del root directory del servicio (`api/`) y no del `package.json` raíz, así que usaba Node 22.14 por defecto. Así queda en la misma versión que Railway.
- **Verificación local**: simulación del build de Render (`NODE_ENV=production npm install` desde `api/`, Node 26). Con develop, `tsx` no se instala; con este cambio sí (v4.23.15). La API arranca con `npm run start` y `/health` responde 200.
- **`render.yaml`**: se corrige el comentario que decía que `npm install` instalaba `tsx` como devDependency. Además, avisa que el servicio real de Render (`quiniapp`) se creó a mano y no lo gestiona el Blueprint: rootDir `api`, start `npm run dev`, sin health check. Su configuración y sus variables hay que alinearlas a mano en el dashboard, en particular `INSTANCE_NAME=render` y `ENABLE_BACKGROUND_JOBS=false`: el deploy del 2026-11-21 arrancó como `instance=main` y con el cron de archivado activo.

### Added - 2026-11-24

- **Código del pasador en `GET /api/polla/private/user`** (`src/polla/user/repository/polla-user.repository.ts`, `getAll`): el embebido pasa de `parent(disabled)` a `parent(disabled, number)` más `grp:polla_group_id(number)`, y cada fila trae `cashier_code` (`{grupo}-{número}` del pasador para un jugador, `null` en el resto). El grupo del jugador es el de su pasador, lo sincroniza la base. Sin migración ni cambio de filtros.
- **`GET /api/private/current_account/latest-date`** (`src/current-account/{route,controller,repository}`): devuelve `{ data: { date: 'YYYY-MM-DD' | null } }` con la fecha de la cuenta corriente más reciente según el rol. CASHIER (pasador): su última fila liquidada, la misma que hoy devuelve `/:id` sin fecha. CAPITALIST y OWNER: toda la red. ADMIN y resto: la red si la organización es raíz, solo su organización si es sub-organización. Por qué: la Cta Cte de QuiniApp lo usa para arrancar con la fecha explícita en vez de depender de "la última". La ruta está registrada antes de `/:id`. Nuevo método `CurrentAccountRepository.getLatestCurrentAccountDate`. Sin migración: `EXPLAIN` local usa `Index Only Scan Backward` sobre `idx_current_accounts_date_org`, sin `Sort`.

### Fixed - 2026-11-23 (POST de archive sin cuerpo con Express 5)

- **`ArchiveController`** (`src/archive/controller/archive.controller.ts`): `triggerArchive`, `runArchive` y `updateActivityForDate` leen `req.body ?? {}`. Con Express 5 (body-parser 2) `req.body` queda en `undefined` cuando el POST llega sin cuerpo JSON, así que un `curl -X POST …/archive/run` sin `-d` (como en `ARCHIVE_SYSTEM.md`) respondía 500 en vez de usar `ARCHIVE_DAYS_TO_KEEP`, y `update-activity` sin cuerpo respondía 500 en vez de 400. El cron diario no pasa por estos handlers.

### Removed - 2026-11-23

- **`helper/validateUUID.ts`**: sin uso, y era el último `z.string().uuid()` que quedaba sin pasar a `z.guid()` después de zod 4.

### Changed - 2026-11-23 (actualización de dependencias y OWASP Top 10)

Escaneo de dependencias con foco en OWASP Top 10:2025. Informe: `docs/auditoria-dependencias-2026-11-23.md`. `npm audit` pasa de **41 vulnerabilidades (16 en producción, 4 críticas)** a **0**. `package-lock.json` se regeneró desde cero con npm 11.20 (Node 26).

- **Express 4.22 → 5.3** (`body-parser` 2, `path-to-regexp` 8). Cierra `proxy-addr` (crítica, IP spoofing), `body-parser`, `qs` y `path-to-regexp` (DoS).
  - `src/index.ts`: se saca `app.options('*', corsMiddleware)`, que en Express 5 tira error al arrancar; `app.use(corsMiddleware)` ya responde los preflight (204).
  - `src/index.ts`: `ensureBody` después de cada `express.json()`. Express 5 deja `req.body` en `undefined` cuando no hay cuerpo JSON (GET/DELETE, o un POST sin Content-Type), y los handlers esperan `{}` como en Express 4.
  - `src/index.ts`: el callback de `app.listen` recibe el error (por ejemplo, EADDRINUSE) y corta el proceso. En Express 5 ya no se caía solo, y arrancaban los jobs sin servidor HTTP.
  - El query parser por defecto pasa a `simple` (`node:querystring`). La API no usa parámetros anidados (`a[b]=1`): las listas van separadas por coma.
  - `@types/express-serve-static-core` queda fijo en 5.0.6 (`overrides` en el `package.json` raíz). La 5.1 tipa `req.params` como `string | string[]` y da 92 errores en 21 rutas.
- **`middlewares/error.middleware.ts`**: los errores del parser de JSON responden 400 (JSON mal formado), 413 (cuerpo demasiado grande) o 415, en vez de 500 (OWASP A10, manejo de condiciones excepcionales). Y `ZodError.errors` → `.issues` (zod 4).
- **zod 3.25 → 4.6.7** (también en helper, web y polla-web): cierra un DoS por memoria (alta). Ver `helper/CHANGELOG.md`. Cambian los mensajes por defecto de zod en los campos sin mensaje propio, por ejemplo "Required" → "Invalid input: expected string, received undefined".
- **Seguridad, minor/patch:** express-rate-limit 8.7.5 (bypass del rate limit con IPv6 mapeada), morgan 1.12.1 (log forging), supabase-js 2.119.2, dayjs, cors, node-cron, express-slow-down y otras.
- **`uuid` eliminado:** los 5 helpers (`lotteryBase`, `resultsBase`, `scheduleBase`, `ticketBase`, `userBase`) y los fixtures de tests usan `randomUUID()` de `node:crypto`.
- **Eliminadas por no usarse:** `pg`, `postgres`, `express-session` (+ tipos), `lusca` (+ tipos), `ts-node`, `ts-node-dev`, `@types/node-cron`, `supertest` (+ tipos).
- **`user/repository/user.repository.ts`**: `insert<IUserEntityBack>()` con tipo explícito. supabase-js 2.119 infiere solo el primer miembro de la unión owner/admin | cajero.
- **`organization/controller/organization.controller.ts`**: los errores re-lanzados llevan `{ cause }` (regla `preserve-caught-error` de ESLint 10).
- **dotenv 16 → 18**: los scripts `test*` usan el binario `dotenv-cli`, porque dotenv 18 trae su propio `dotenv` y pisa el de dotenv-cli. Los `dotenv.config()` pasan `{ quiet: true }`.
- **jest 29 → 30** (+ `@types/jest` 30). `overrides` en la raíz llevan `glob` a 14 y `minimatch` a 11 dentro de jest, porque jest 30.5.2 todavía trae versiones con advisories. jest sigue sin `jest.config` (ver el informe).
- **TypeScript 5.9 → 6.0.3** (raíz y workspaces). TS 7 no: es el compilador nativo y typescript-eslint/ts-jest no lo soportan todavía.
  - `tsconfig.base.json` y `api/tsconfig.json`: `moduleResolution: "bundler"` y sin `baseUrl` (deprecados en TS 6). `api/tsconfig.json` agrega `paths` `src/*` y `envs` (antes resolvían por `baseUrl`), `types: ["node"]` y `lib: ["ES2022"]`.
- **Supabase CLI 2.65 → 3.3** (devDependency):
  - `supabase/config.toml`: `[inbucket]` → `[local_smtp]`, y `enable_signup` → `enabled` en `[auth.email]` y `[auth.sms]`.
  - Los comandos de base apuntan al stack local por defecto. Para una base hosteada se usa `--remote=<url>` (antes `--db-url`), y como cambia una base remota pide `--yes`.
  - `supabase/tests/README.md` y `database/db.connection.ts` actualizados.
- **ESLint 9 → 10** (raíz), lint-staged 15 → 17, prettier 3.10. Se saca `eslint-plugin-prettier`, que no se usaba.
- **`src/index.ts`**: `isAllowedOrigin` sin asignación inútil (regla `no-useless-assignment`).
- **CI** (`.github/workflows/ci.yml`): `npm ci` en vez de `npm install` y gate `npm audit --omit=dev --audit-level=high` (OWASP A03/A08). Además lint, typecheck, tests y build de polla-web y web, y `permissions: contents: read`.
- **Dependabot** (`.github/dependabot.yml`, nuevo): npm y GitHub Actions, semanal hacia `develop`, minor/patch agrupados, cooldown de 7 días (14 para major). Ignora los major de Tailwind (PR aparte) y TypeScript.
- **`scripts/prepare.js`**: instala los hooks con husky 9 (antes la función no se llamaba nunca). No corre en CI, Vercel ni producción.
- Verificado con Node 26.13.1:
  - `tsc` y ESLint.
  - La API arranca contra Supabase local y responden bien login, preflight, POST sin body, JSON inválido, 413, 404 y logout. Una segunda instancia en el mismo puerto termina con código 1.
  - `supabase test db` con la CLI 3: 513 tests.

### Changed - 2026-11-23 (`@types/node` 26)

- **`@types/node`** `^22.19.3` → `^26.6.6`, la misma versión de Node que corre la API (`engines.node: "26.x"`). web y polla-web también pasan a Node 26 en Vercel (ver sus CHANGELOG).
- `package-lock.json` regenerado con npm 11.20, que viene con Node 26. Se van restos que ya nadie usaba: `@swc/core` (de `@vitejs/plugin-react-swc`, que se sacó con Vite 8) y un `jiti` 2.4.2 huérfano. Tailwind sigue con su `jiti` 1.21.
- npm 11 avisa al instalar que hay dependencias con install scripts sin aprobar en `allowScripts` (bcrypt, esbuild, supabase, etc.). Por ahora solo avisa y los scripts corren igual; los saltea solo si están denegados explícitamente.
- Verificado con Node 26.13.1: `tsc --noEmit` y ESLint pasan, la API arranca contra Supabase local, y el login de la Polla (bcrypt + base + JWT) anda.

### Fixed - 2026-11-22 (Node 26: la API no arrancaba en Railway)

- **`engines.node: "26.x"`** en el `package.json` raíz (y en `package-lock.json`). Railway y Render construyen desde la raíz y toman de ahí la versión de Node. CI (`.github/workflows/ci.yml`) también pasa a Node 26.
- Por qué: Railway no tenía versión fijada y corría Node 18.20.5. Con `tsx` 4.23 en Node 18 no se aplican los `paths` del tsconfig y la API se caía al arrancar: `ERR_MODULE_NOT_FOUND: Cannot find package '@helper/errors'`. Reproducido en local: Node 18 + tsx 4.23.15 falla, Node 18 + tsx 4.20.3 anda, Node 20 y Node 26 andan. No se vuelve a tsx 4.20 porque rompe Vite 8 (ver la entrada de abajo). Además, Node 18 ya no tiene soporte.
- Verificado con Node 26.13.1: carga todo el grafo de módulos de `src/index.ts` con tsx (incluido `bcrypt` nativo) y pasan los 252 tests de polla-web.
- **`railway.toml`** (raíz, nuevo): la config de build y deploy de Railway sale del repo y pisa al dashboard. Solo las variables de entorno siguen en el dashboard.
  - `builder = "railpack"`: Nixpacks solo soporta Node hasta la 23. Con `26.x` vuelve sin avisar al default (18) y la API sigue cayéndose. Railpack respeta `engines.node` y deja `NPM_CONFIG_PRODUCTION=false`, así que instala `tsx` (devDependency).
  - `buildCommand = "node --version"`: la API no se compila. Sin esto, Railpack corre el `build` de la raíz, que arma web y polla-web y falla en `helper` (no tiene script `build`). Además deja en el log la versión de Node.
  - `startCommand = "npm --workspace api run start"` (`tsx src/index.ts`), igual que Render. Antes Railway corría `npm run api`, que es `tsx watch`, pensado para desarrollo.
  - `healthcheckPath = "/health"` (no toca la base, timeout 300 s): si la API no levanta, Railway sigue sirviendo el deploy anterior en vez de cortar el servicio. `restartPolicyType = "ON_FAILURE"` (10 reintentos) y `sleepApplication = false` (corre los jobs de fondo).

### Changed - 2026-11-21 (tsx 4.23, necesario para Vite 8)

- **`tsx`** `^4.19.3` → `^4.23.15`. Es el runtime de la API en Railway/Render y en dev. Por qué: `tsx` 4.20 traía `esbuild@0.25`, que quedaba en la raíz del monorepo y no cumple el peer de Vite 8 (`esbuild ^0.27 || ^0.28`). Por eso npm dejaba Vite 8 anidado en cada workspace y Vitest, que vive en la raíz, no lo encontraba. `tsx` 4.23 usa `esbuild ~0.28`.
- Verificado: la API levanta con `npx tsx src/index.ts` contra Supabase local, responde `/health` y atiende el login de web y polla-web.

### Changed - 2026-11-21 (los grupos no tienen pagos)

- **`liquidateGroup` y `liquidateGroups`** (`polla-edition-account.repository.ts`): mandan siempre `p_payment = 0` / `payment: 0` al RPC; la firma de `liquidateGroup` ya no recibe `payment`. `POST /edition_account/:editionId/group_liquidate` y `/group_liquidate_many` aceptan solo `collection`: un `payment` en el body se descarta. Por qué: los grupos solo registran cobros (lo que el admin transfiere de la parte del capitalista).
- La base no cambia: `polla_group_edition_movements` sigue admitiendo PAYMENT y la respuesta sigue trayendo `payments`, que queda en 0.

### Fixed - 2026-11-20 (revisión final de cobros de grupo y selector de ediciones)

- **`GET /edition`** (`polla-edition.repository.ts`): el orden suma el desempate `polla_edition_id` después de `start_date DESC`, porque ahora se pagina con OFFSET y dos ediciones con la misma fecha de inicio en el borde de una página se podían repetir o saltear. Comentario de por qué OFFSET alcanza (ediciones: conjunto chico y acotado).
- **`polla-errors.ts`**: `POLLA_GROUP_MOVEMENT_INVALID` y el CHECK `polla_group_edition_movements_amount_check` pasan a 400 (antes `PUT /group_movements/:id` con un monto inválido daba 500).
- **`polla-edition-account.repository.ts`** (`groupMovements`): comentario de por qué no lleva LIMIT (a lo sumo 2 movimientos por liquidación de un grupo en una edición).
- **pgTAP** `270_polla_group_edition_movements.test.sql`: caso del lote exitoso con cobro y pago en dos grupos (guarda las claves JSONB) y comentario sobre el assert posterior a `throws_like`.

### Changed - 2026-11-20 (selector de ediciones de a 10)

- **`GET /edition?ids=a,b,c`** (`polla-edition.route.ts`): ediciones puntuales por id (UUID sin repetir, hasta 60; si no, 400), siempre de la organización de la sesión (`resolveOrganizationId`), todas en una página y sin COUNT; ignora los demás filtros. Usa el filtro `ids` que ya tenía `PollaEditionRepository.getAll` (PK, sin índice nuevo). Por qué: la web nombra las ediciones que no están cargadas en un selector paginado (cortesías en Administrar jugadas, títulos del parte diario de grupos por rango).

### Added - 2026-11-20 (estado de la edición en las jugadas)

- **`GET /bet`**: cada jugada trae `edition_status` (vista pública y de staff). Sale del embed `polla_editions(status)` en `BET_COLUMNS` (`polla-bet.repository.ts`), aplanado en `withDerivedFields`; el objeto anidado no se expone. Por qué: el front ya no necesita tener cargada la edición para saber si una jugada perdió.

### Added - 2026-11-19 (cobros y pagos de grupo)

- El trigger `polla_group_edition_movement_sync` toma el mismo candado advisory que la liquidación del grupo (`polla-group-edition-liq:<grupo>:<edición>`), para que las sumas no queden viejas con escrituras concurrentes.
- **Migración `20261119234738_polla_group_edition_movements.sql`**: tabla `polla_group_edition_movements` (COLLECTION/PAYMENT, `amount > 0`, borrado lógico, índice `(polla_group_id, polla_edition_id) WHERE deleted_at IS NULL`, RLS y grants como los movimientos de pasadores) y columnas `polla_group_edition_accounts.collections` / `payments`, que mantiene el trigger `trg_polla_group_edition_movement_sync` (recalcula las sumas de los vigentes; no toca `edited_at`).
- **`polla_liquidate_group_edition`**: la firma suma `p_collection` y `p_payment` (nulo = 0, < 0 lanza `POLLA_GROUP_MOVEMENT_INVALID`); cada monto > 0 inserta un movimiento después del upsert y devuelve la fila releída. `polla_liquidate_group_editions`: cada entrada acepta `collection` y `payment`; sigue todo o nada. Los tests 180, 230 y 250 pasan los dos argumentos nuevos.
- **`POST /edition_account/:editionId/group_liquidate` y `/group_liquidate_many`**: aceptan `collection` y `payment` (>= 0) por grupo.
- **`GET /edition_account/:editionId/group_movements?polla_group_id=`**, **`PUT /edition_account/group_movements/:id`** (`{ amount > 0 }`) y **`DELETE /edition_account/group_movements/:id`** (borrado lógico): `accountGuard` (el admin recibe 403). Repositorio: `groupMovements`, `updateGroupMovement`, `deleteGroupMovement`; `GROUP_EDITION_ACCOUNT_COLUMNS` suma `collections, payments`.

### Fixed - 2026-11-18 (ajustes de la revisión de liquidaciones de grupo e imagen)

- **`GET /edition_account/group_mine`**: usa `PollaEditionAccountRepository.groupAccountsOfGroup` (nuevo), con orden `edited_at` desc + `polla_group_edition_account_id` desc y tope `GROUP_MINE_MAX_ROWS` (500) en la base. `groupAccounts` (llamadas del dueño) no cambia. La ruta sigue ordenando por `start_date` de la edición.
- `GET /group_account/mine`: comentario de por qué el OFFSET está acotado (una fila por liquidación de un solo grupo; misma paginación que `GET /`).

### Added - 2026-11-18 (el admin ve las liquidaciones de su grupo)

- **`GET /edition_account/group_mine`** (`polla-edition-account.route.ts`): guard `ADMIN`; devuelve `{ liquidations: [{ edition, account }] }` con las liquidaciones de su grupo por edición, de la más nueva a la más vieja (`start_date`). El grupo (`user.polla_group_id`) y la organización salen solo de la sesión; no lee nada del query.
- **`GET /group_account/mine`** (`polla-group-account.route.ts`): guard `ADMIN`; la misma respuesta paginada que `GET /group_account`, siempre con el grupo y la organización de la sesión (ignora `polla_group_id` del query).
- `group_account`: el `router.use` global pasa a guards por ruta (`GET /` sigue con `POLLA_ACCOUNT_ROLES`). El resto de las rutas de `edition_account` siguen cerradas al admin.
- Sin índice nuevo: `polla_group_edition_accounts_group_edition_uniq` y `polla_group_accounts_group_date_uniq` cubren el filtro por grupo.

### Changed - 2026-11-18 (rendimiento SQL — Fase 1c: get_archive_stats estimado e índices de tickets sin uso)

- **`get_archive_stats`** (migración `20261118061355_perf_get_archive_stats_estimate.sql`):
  - Por qué: tardaba ~4,2 s en prod porque contaba `bets_archive` completa (~3,3M filas, ~1 GB) leyéndola de disco. Lo llama el cron de archivado dos veces por noche, solo para el log, y `GET /api/private/archive/stats`.
  - Las tablas principales siguen con conteo exacto; las de archivo pasan a `pg_stat_user_tables.n_live_tup` (estimación). La respuesta agrega `archive_tables.is_estimate: true`.
  - `CREATE OR REPLACE`: conserva los grants y el `search_path`.
- **`archive.service.ts`**: el fallback manual cuenta el archivo con `count: 'estimated'`; `IArchiveStats.archive_tables.is_estimate`.
- **`cron.service.ts`**: el log marca los conteos del archivo como "(aprox.)".
- **Drop de índices de `tickets` sin uso** (una migración por índice, `DROP INDEX CONCURRENTLY IF EXISTS`):
  - `idx_tickets_total_prize` (`20261118061356`);
  - `idx_tickets_winner_deleted_created` (`20261118061357`);
  - `idx_tickets_winner_user_deleted_created` (`20261118061358`);
  - `idx_tickets_date_deleted_winner_created` (`20261118061359`).

  Tienen 0 usos en el delta de 24 h de prod y prácticamente ninguno en 14 meses. Cada carga de ticket los mantenía, y los que incluyen `winner` o `total_prize` impedían updates HOT en `generate_winners`.

### Changed - 2026-11-18 (rendimiento SQL — Fase 1b: generate_winners solo escribe lo que cambia)

**Qué cambia.** Cargar resultados (`generate_winners_and_calculate_accounts`) deja de reescribir todas las jugadas y tickets del turno: solo actualiza las filas cuyo premio, aciertos o estado de ganador cambian. Mismo resultado.

- **Por qué.** En prod (delta de 24 h de `pg_stat_statements`) cada carga de resultados tardaba ~311 ms y tocaba ~50k buffers. Las jugadas se insertan con `prize 0`, `hits 0` y `winner false`, así que el `UPDATE` era un no-op para casi todas. Igual creaba una versión nueva de cada fila y, como la mayoría de esos updates no son HOT, una entrada en cada índice de `bets`.
- **Migración `20261118054824_perf_generate_winners_skip_unchanged.sql`** (`CREATE OR REPLACE` de `generate_winners`, misma firma, conserva grants y `search_path`):
  - `UPDATE bets` / `UPDATE tickets` solo donde los valores son distintos (`IS DISTINCT FROM`);
  - los totales por ticket y turno se calculan desde todas las jugadas del turno (`calculated_payouts`), no desde el `RETURNING` del `UPDATE`;
  - el JSON devuelto (`affected_tickets`, `winner_tickets`) cuenta lo mismo que antes.
- **Verificación:**
  - pgTAP `260_generate_winners_skip_unchanged.test.sql` (19 tests): premios por jugada y por ticket sumando turnos, conteos del JSON, re-run sin reescrituras (ctid igual) y corrección de resultados que da vuelta ganadoras;
  - en local, checksums iguales a la versión anterior en jugadas, tickets, `ticket_prizes_by_turn` y cuentas corrientes;
  - con 24,5k jugadas por turno, la primera carga baja de 27,6 s a 3,8 s y el re-run de 12 s a 3,2 s, con 1,2k bloques modificados en lugar de 73k.

### Added - 2026-11-18 (parte diario de grupos por rango)

- **`GET /edition_account/group_accounts?from=YYYY-MM-DD&to=YYYY-MM-DD`**: las liquidaciones de grupo de la organización hechas en ese rango.
  - Filtra por fecha de liquidación (`edited_at`), con bordes semiabiertos en hora de Argentina: `[from 00:00, to + 1 00:00)`, UTC-3.
  - Valida que vengan las dos fechas, Desde ≤ Hasta ≤ hoy y hasta `POLLA_GROUP_REPORT_MAX_DAYS` (62) días; si no, 400.
  - Ordena por `edited_at` y id, con tope de 5000 filas (400 si se pasa).
  - Sin `from`/`to` sigue igual (por edición o grupo, ordenado por nombre).
  - Columnas explícitas en lugar de `select('*')`.
- **Migración `20261117235041_polla_group_edition_accounts_edited_idx.sql`**: índice `(polla_organization_id, edited_at, polla_group_edition_account_id)`. Con `EXPLAIN` es un Index Scan con la organización y el rango como condición de acceso, y sin `Sort`.

### Added - 2026-11-17 (% del admin de grupo y liquidar varios grupos)

- **Migración `20261117233719_polla_admin_percentage.sql`:**
  - `polla_users.admin_percentage NUMERIC(5,2)`: el % de ganancia del admin de grupo. Lo tiene solo un ADMIN, de 0 a 100 (`polla_users_admin_percentage_check`). NULL quiere decir que se carga a mano al liquidar; los admins que ya existían quedan así.
  - `polla_create_group_with_admin` lee `p_admin->>'admin_percentage'`.
  - `polla_liquidate_group_edition`: si el admin activo del grupo tiene %, usa ese e ignora el que manda el cliente; si no, exige uno válido (`POLLA_GROUP_PERCENTAGE_INVALID`). El control se hace antes de redondear, así un valor fuera de rango no desborda.
  - `polla_liquidate_group_editions(org, edition, entries JSONB, actor)` (nueva): liquida varios grupos por número de grupo, en una transacción.
    - Si uno falla, se deshace todo y el error dice qué grupo: `POLLA_GROUP_BATCH[Grupo N - Nombre] <error>`.
    - Otros errores: `POLLA_GROUP_BATCH_EMPTY`, `POLLA_GROUP_BATCH_DUPLICATED`, y `POLLA_GROUP_NOT_FOUND` si el grupo es de otra organización.
- **`POST /edition_account/:editionId/group_liquidate_many`** (`POLLA_ACCOUNT_ROLES`), con body `{ groups: [{ polla_group_id, admin_percentage? }] }`. Repository: `liquidateGroups`.
- **`POST /edition_account/:editionId/group_liquidate`**: `admin_percentage` pasa a ser opcional.
- **`PUT /user/:id`** acepta `admin_percentage`, solo para un ADMIN (si no, 400) y solo si lo cambia superadmin, capitalista o dueño (si no, 403). El admin no se cambia su propio %.
- **Grupos:**
  - `GET /group` devuelve `admin.admin_percentage`;
  - el alta del grupo y "Asignar admin" (con admin nuevo) guardan el %.
  - `PUBLIC_COLUMNS` de usuarios suma la columna.
- **`mapPollaError`** (`helper/polla-errors.ts`): traduce `POLLA_GROUP_BATCH[...]` con el error de adentro y le antepone el grupo.
- **pgTAP `250_polla_admin_percentage.test.sql`** (16 pruebas): el CHECK, el alta con y sin %, que el % del admin gane, que sin % haya que mandarlo, el lote, el lote que falla sin liquidar ninguno, vacío, repetidos y grupo inexistente.

### Changed - 2026-11-16 (rendimiento SQL — Fase 1: keyset en jugadas y tickets)

**Qué cambia.** `GET /bet` (modo lista) y `GET /ticket` pasan de offset + `count: 'exact'` en cada página a **paginación keyset** con índices alineados. Medido en local (122k jugadas por organización y día): la página 1 de jugadas baja de 390 ms a 0,8 ms y una página profunda de 448 ms (sort en disco) a 0,3 ms. Plan y mediciones: `docs/plan-rendimiento-sql.md`, `docs/rendimiento-sql-baseline.md`.

#### Migraciones (una por archivo: `CREATE INDEX CONCURRENTLY` tiene que ser la única sentencia)
- `20261116213606_perf_idx_bets_org_date_feed.sql`: `bets (organization_id, date, created_at DESC, bet_order, bet_id) WHERE deleted_at IS NULL`.
- `20261116213607_perf_idx_bets_archive_org_date_feed.sql`: el mismo sobre `bets_archive`. Hasta ahora ningún índice del archivo empezaba por organización.
- `20261116213608_perf_idx_tickets_org_date_feed.sql`: `tickets (organization_id, date, created_at DESC, ticket_id DESC) WHERE deleted_at IS NULL`.
- `20261116213609_perf_idx_tickets_archive_org_date_feed.sql`: el mismo sobre `tickets_archive`.
- Reemplazan a `idx_bets_org_date_active` y a `idx_tickets_date_org_active`, que se dropean en la Fase 6 después de medir en prod.
- Después del push, verificar `SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;`.

#### API
- **`api/src/utils/keyset.ts`** (nuevo): helper compartido de cursores.
  - `encodeCursor` / `decodeCursor`: base64url opaco con validación de cada parte; un cursor inválido responde 400.
  - `keysetPage`: hace `limit + 1` → `hasMore` + `next_cursor`.
  - `parsePageSize`: tope `MAX_PAGE_SIZE = 900`, porque PostgREST corta en `max_rows` = 1000.
  - `parsePageNumber`: guard de NaN.
  - Tests en `keyset.test.ts` (`node:test`).
  - Polla (`polla-bet.repository.ts`) pasa a usar este helper sin cambio de comportamiento.
- **`BetRepository.getAllBets`**:
  - Recibe `cursor` en vez de `page`. Orden `created_at DESC, bet_order ASC, bet_id ASC`, con desempate único: en prod hay hasta 1.254 jugadas con el mismo `created_at`.
  - Filtro `lte` redundante + `or` para el desempate. Sin count.
  - Organización por `eq`: con `in` (`= ANY`) el índice no entrega el orden.
  - Select explícito (columnas de `parseBet` + `lotteries`/`schedules` achicados).
  - `ticket_number` se filtra directo sobre `bets`, sin la consulta previa a `tickets`.
- **`BetController.getAllBets`** (modo lista):
  - Respuesta `pagination: { pageSize, hasMore, next_cursor }`.
  - Los totales del día (`aggregates`) se calculan solo en la primera request (sin cursor), en paralelo con la página y con la misma semántica (filtros base).
  - Con `ticket_number` ya no se llama a `getAmountsByTicket`: nadie leía esos agregados y el detalle del ticket usa `GET /bet/amounts`.
  - El modo agrupado sigue con `page`.
- **`GET /bet`**: acepta `cursor`, topea `limit` y un cursor inválido responde 400 (los `AppError` pasan al middleware de errores).
- **`TicketRepository.getAll` / `TicketController.getAll` / `GET /ticket`**:
  - Keyset con orden `created_at DESC, ticket_id DESC` y select explícito.
  - `count: 'exact'` solo en la primera request, como `pagination.totalCount`, que alimenta "Cantidad de Tickets".
  - El parámetro `page` ya no se usa.

#### Verificación
- `api/scripts/verify-keyset.ts` (solo local; aborta si `SUPABASE_URL` no es localhost) recorre con cursor sobre el dataset de `seed_perf.sql`:
  - jugadas del día, por pasador, por ticket y en un día archivado;
  - tickets;
  - el feed de Polla en sus dos órdenes.
- Comprueba:
  - orden estricto;
  - recorrido = `COUNT(*)`;
  - totales = suma recorrida;
  - `totalCount` = `COUNT(*)`;
  - cursor manipulado → 400.

### Added - 2026-11-16 (rendimiento SQL — Fase 0: scripts de medición)

**Qué cambia.** Nada en runtime: scripts para medir antes de tocar índices o queries (plan en `docs/plan-rendimiento-sql.md`, mediciones en `docs/rendimiento-sql-baseline.md`).

- **`api/supabase/scripts/perf_baseline.sql`** (solo lectura, para prod o develop vía psql). Abre la sesión con `default_transaction_read_only = on` y `statement_timeout = 60s`. Releva:
  - configuración del planner;
  - tamaño, actividad (seq vs idx, HOT updates, vacuum) y uso de cada índice de `bets`, `bets_archive`, `tickets`, `tickets_archive` y `polla_bets`;
  - definiciones reales de esos índices;
  - top 20 de `pg_stat_statements` por tiempo total y por tiempo medio;
  - NULL en `created_at` / `bet_order`, que bloquearían el keyset;
  - volumen por organización y día;
  - formatos de `ticket_number` de Polla, para validar la futura columna `ticket_stamp`.
- **`api/supabase/scripts/perf_stats_snapshot.sql`** (solo lectura) y **`perf_stats_diff.ts`** (local, solo lee archivos). La primera saca una foto CSV de los contadores acumulados (`pg_stat_statements`, `pg_stat_user_indexes`, `pg_stat_user_tables`). La segunda compara dos fotos (T0/T1) y muestra el estado **actual** sin resetear estadísticas: en prod acumulan desde 2025-09-16 y mezclan problemas ya resueltos.
- **`api/supabase/scripts/seed_perf.sql`** (solo local; exige `-v confirm_local=yes`).
  - Genera 1M `bets`, 200k `tickets`, ~1M `bets_archive`, ~204k `tickets_archive` y 300k `polla_bets` en organizaciones `perf-org-*` / `perf-polla-*`.
  - Incluye empates de `created_at` a propósito, para probar desempates de keyset.
  - Es idempotente: borra lo sembrado antes, incluidas las tablas de Polla que la UI pudo haber llenado.
  - Termina con `ANALYZE`.
- **`api/supabase/scripts/perf_explain_local.sql`** (solo local).
  - Corre `EXPLAIN (ANALYZE, BUFFERS)` de las queries calientes: `GET /bet` y `GET /ticket` (página 1, página profunda, count, archivo, ticket), feed de Polla con cursores profundos (OR actual, acceso redundante y row values) y "Revisar ticket".
  - Para el interior de las RPC (agrupadas, totales, cuentas por edición, ventas) usa `auto_explain`.
  - Es el gate de aceptación de cada fase.
- **Verificado:** Supabase CLI v2.65.7 corre cada archivo de migración como pipeline. `CREATE INDEX CONCURRENTLY` funciona solo como única sentencia del archivo; con dos o más sentencias falla (SQLSTATE 25001) y deja estado parcial. Documentado en `CLAUDE.md` (*SQL Performance*) y en el baseline.

### Added - 2026-11-16 (editar cobros y pagos del historial por fecha)

**Qué cambia.** En el historial por fechas se pueden corregir los cobros y pagos de un día de un pasador, liquidado o no. La diferencia se arrastra al saldo de todos sus días siguientes. Los reclamos no se editan: cambiarían el pase, el subtotal y la comisión ya liquidados (un reclamo nuevo va en la cuenta por edición).

- **Migración `20261116081045_polla_edit_current_account_payments`**: función nueva `polla_edit_current_account_payments(p_organization_id, p_current_account_id, p_collections, p_paid) RETURNS polla_current_accounts`, en una sola transacción:
  - bloquea (`FOR UPDATE`) el día y los días siguientes del pasador, en orden de fecha;
  - `delta = (cobros viejos − cobros nuevos) + (pagos nuevos − pagos viejos)`;
  - el día editado guarda los cobros y pagos nuevos y `total + delta`; cada día siguiente, `previous_balance + delta` y `total + delta`; todos con `edited_at = NOW()`. Sin diferencia, los días siguientes no se tocan;
  - nada más cambia: pase, borradas, premios, reclamos, comisión, subtotal, ganancia, arrastre, deje e `is_liquidated`. Las liquidaciones de grupos por fecha tampoco (salen de los subtotales);
  - errores: `POLLA_CURRENT_ACCOUNT_AMOUNT_INVALID` (monto vacío, negativo, con más de 2 decimales o fuera de `NUMERIC(12,2)`) y `POLLA_CURRENT_ACCOUNT_NOT_FOUND` (el día no existe o es de otra organización);
  - `REVOKE` a `PUBLIC`, `anon` y `authenticated`; `GRANT EXECUTE` a `service_role`.
  - Rollback: `DROP FUNCTION polla_edit_current_account_payments(UUID, UUID, NUMERIC, NUMERIC);`.
- **`PUT /current_account/:id`** (`polla-current-account.route.ts`, `editPaymentsHandler`): body `{ collections, paid }` validado con `pollaCurrentAccountPaymentsSchema` (400 si falla), id validado como UUID, organización de la sesión y guard `POLLA_ACCOUNT_ROLES` (dueño, capitalista y superadmin; el pasador y el admin reciben 403). Responde `200 { data: { account } }` con la fila editada.
- **`PollaCurrentAccountRepository.editPayments`**: llama al RPC con `throwIfPollaError`.
- **Error `POLLA_CURRENT_ACCOUNT_AMOUNT_INVALID`** (`polla-errors.ts`): 400 "Monto inválido".
- **Test pgTAP `240_polla_edit_current_account_payments`** (26 pruebas):
  - editar un día propaga la diferencia a los días siguientes, liquidados y sin liquidar;
  - el resto de las columnas e `is_liquidated` no cambian, y `edited_at` se actualiza;
  - otro pasador y otra organización quedan iguales;
  - el último día del pasador y un día del medio (cobros y pagos a la vez);
  - sin diferencia no se tocan los días siguientes;
  - montos negativos, vacíos o con 3 decimales dan `POLLA_CURRENT_ACCOUNT_AMOUNT_INVALID`; un día de otra organización o inexistente, `POLLA_CURRENT_ACCOUNT_NOT_FOUND`.

### Changed - 2026-11-16 (pollas con la carga abierta en Pollas a liquidar)

**Qué cambia.** Una polla que ya empezó aparece en "Pollas a liquidar" aunque la carga siga abierta, para ir cargando cobros y pagos desde el primer día. Liquidarla (pasadores o grupo) o marcarla como liquidada sigue bloqueado hasta que la carga cierre.

- **Migración `20261116074720_polla_edition_account_open_load`** (mismas firmas, `CREATE OR REPLACE`):
  - **`polla_edition_account_list`**: además de las de carga cerrada, entran las que tienen `start_date <= polla_today()`. Las de carga abierta que todavía no empezaron siguen afuera. Cada fila trae `load_open` (`polla_now() < polla_edition_load_close(e)`). Mantiene su `REVOKE` y `GRANT`.
  - **`polla_validate_edition_account_movement`**: se saca el control de `20261115210000`. Los cobros, pagos y reclamos se cargan y se editan también con la carga abierta.
  - **`polla_liquidate_group_edition`**: lee la edición (`POLLA_EDITION_NOT_FOUND` si no es de la organización o está borrada) y con la carga abierta tira `POLLA_EDITION_LOAD_OPEN`. Mantiene su `REVOKE` y `GRANT`. "Generar liquidación" ya fallaba con la carga abierta (`polla_liquidate_edition_accounts`), y como corre en una transacción no deja los movimientos que inserta antes.
  - **`polla_set_edition_liquidated`** (`PUT /edition_account/:editionId/liquidated`): marcar la edición como liquidada con la carga abierta tira `POLLA_EDITION_LOAD_OPEN` (400 "La carga de esta edición todavía no cerró"). Desmarcarla anda siempre. Mantiene su `REVOKE` y `GRANT`.
  - Rollback: volver a crear las definiciones de `20261115204744`, `20261115210000`, `20261114150000` y `20261114141228` (`polla_set_edition_liquidated`).
- **`GET /edition_account`**: cada ítem trae `load_open`. `listHandler` pasa la fila tal cual, así que solo se actualizan los comentarios de la ruta y del repositorio.
- El error `POLLA_EDITION_LOAD_OPEN` ya respondía 400 "La carga de esta edición todavía no cerró".
- **Test pgTAP `230_polla_edition_account_open_load`** (15 pruebas):
  - la lista trae la polla con la carga cerrada y la que empieza hoy, pero no la que empieza mañana;
  - `load_open` en `true` y en `false`;
  - un cobro se carga con la carga abierta;
  - "Generar liquidación" falla con `POLLA_EDITION_LOAD_OPEN`. No hay assert de "no deja movimientos": `throws_ok` corre en una subtransacción y no podría fallar; eso lo garantiza la transacción única del RPC y lo prueba el E2E;
  - liquidar el grupo falla con `POLLA_EDITION_LOAD_OPEN`, y con `POLLA_EDITION_NOT_FOUND` si la edición no existe o está borrada;
  - marcar como liquidada falla con la carga abierta y anda con la carga cerrada; desmarcar anda en las dos.
- **Test pgTAP `220_polla_edition_account_list_and_groups`**: cargar y editar movimientos con la carga abierta pasan de `throws_ok` a `lives_ok`, porque la base ya no los rechaza (darlos de baja ya era `lives_ok`).

### Added - 2026-11-15 (tests de la lista, grupos, pasador eliminado y movimientos)

- **Test pgTAP `220_polla_edition_account_list_and_groups`** (24 pruebas):
  - **Lista:** contadores sin los liquidados en cero, Debe/Cobra separados, filtros (realizadas, a liquidar y rango), páginas con `total_count`, sin contadores y la llamada vieja.
  - **Pasador eliminado:** con liquidación aparece; donde no tuvo nada, no.
  - **Grupos:** todos los grupos ordenados, iguales a pedirlos de a uno, con su pendiente y su base; también una edición que no existe.
  - **Movimientos:** con la carga abierta no se cargan ni se editan, pero se dan de baja.

### Changed - 2026-11-15 (lista de ediciones paginada y Grupos en una consulta)

- **Migración `20261115204744_polla_edition_account_list_paged`**: `polla_edition_account_list` pasa a `(p_organization_id, p_liquidated, p_from, p_to, p_with_counts, p_limit, p_offset)`. Es `DROP` y `CREATE`; la llamada con solo la organización sigue andando.
  - **Filtros:** liquidadas o no, rango de inicio y página. La cuenta se calcula solo para las ediciones de la página.
  - `p_with_counts = FALSE` no calcula la cuenta y devuelve los contadores en `NULL`.
  - Cada fila trae `total_count`: cuántas hay con esos filtros, sin la página.
  - **Contadores:** `cashiers_count` y `liquidated_count` cuentan solo a los pasadores con jugadas, borradas o movimientos. Antes, un liquidado en cero sumaba a los liquidados y podía quedar "52 de 1".
  - `owed` se reemplaza por `owed_by_cashiers` (lo que deben) y `owed_to_cashiers` (lo que hay que pagarles), sin compensar.
- **Migración `20261115205800_polla_group_edition_account_previews`**: `polla_group_edition_account_previews(org, edition)` devuelve la cuenta de todos los grupos de la organización, ordenados por nombre, y calcula la cuenta de la edición una sola vez.
- **`GET /edition_account`**:
  - Filtros: `status` (`pending` | `done`), `from`, `to` (fechas ISO), `counts=false`, `page` y `limit` (hasta 200).
  - Responde paginado: `{ editions: { data, pagination } }`.
  - `loadEditions` trae las ediciones por id en tandas de 100.
- **`GET /edition_account/:editionId/group_previews`**: una sola consulta con la función nueva. Antes hacía una por grupo y cortaba en 100 grupos. Sale el método `groupPreview` del repositorio.

### Changed - 2026-11-15 (movimientos solo con la carga cerrada)

- **Migración `20261115210000_polla_movements_after_load_close`**: el trigger `polla_validate_edition_account_movement` rechaza cobros, pagos y reclamos (`POLLA_EDITION_LOAD_OPEN`) en una edición con la carga todavía abierta, al cargarlos y al editarlos. Darlos de baja sigue andando siempre. Antes, `POST /edition_account/:id/movements` los aceptaba si se llamaba a la API directo; la web ya solo los cargaba con la carga cerrada.

### Fixed - 2026-11-15 (pasador eliminado en la cuenta por edición)

- **Migración `20261115205500_polla_edition_account_deleted_cashier`**: `polla_edition_account_base` (misma firma) suma a la cuenta de una edición al pasador eliminado (soft delete) que tiene una liquidación en ella. Antes, si además le habían borrado todos los tickets sin descontar y no tenía movimientos, desaparecía de la lista junto con su liquidación. El deshabilitado ya aparecía siempre.

### Added - 2026-11-15 ("Generar liquidación" por edición)

**Qué cambia.** La liquidación de los pasadores de una edición se genera desde un modal, como en QuiniApp: se tilda a quién liquidar y se escribe lo que se suma hoy en reclamos, cobros y pagos. Al generar, la edición queda marcada como liquidada. Después se sigue editando a medida que los pasadores pagan (los movimientos son siempre en vivo).

- **Migración `20261115195936_polla_generate_edition_liquidation`**: `polla_generate_edition_liquidation(p_organization_id, p_edition_id, p_actor_id, p_entries, p_ticket_source)`, en una transacción:
  - `p_entries` es `[{ polla_user_id, collection, payment, claim }]`. Carga como movimientos de hoy los cobros y pagos mayores a 0 y los reclamos distintos de 0.
  - Liquida a esos pasadores con `polla_liquidate_edition_accounts`; la foto incluye los movimientos recién cargados.
  - Marca la edición. Si ya estaba marcada, conserva quién y cuándo la marcó primero.
  - Sin `p_ticket_source` y con las jugadas cambiadas desde la liquidación anterior, devuelve `DIFFERENCES` sin escribir nada, tampoco los movimientos.
  - Errores nuevos: `POLLA_EDITION_LIQUIDATION_DUPLICATE` (pasador repetido) y `POLLA_EDITION_LIQUIDATION_AMOUNT_INVALID` (cobro o pago negativo).
  - No usa tabla temporal propia.
- **`POST /edition_account/:editionId/generate`** (nuevo, `polla-edition-account.route.ts`): `{ entries, ticket_source? }`, para dueño, capitalista y superadmin. Repositorio: `generate`. La respuesta tiene la misma forma que `POST /:editionId/liquidate`.
- `POST /:editionId/liquidate` y `PUT /:editionId/liquidated` siguen existiendo, pero la web ya no los usa.
- **Tests pgTAP:** `210_polla_generate_edition_liquidation` cubre:
  - movimientos, foto y marca;
  - el pasador en cero;
  - volver a generar sin perder la primera marca;
  - las diferencias, que no escriben nada, y seguir con la nueva;
  - los errores (vacío, repetido, negativo, quien no es pasador y la carga abierta, que no deja el cobro cargado).

### Added - 2026-11-15 (habilitar y deshabilitar usuarios)

**Qué cambia.** Un usuario se habilita o deshabilita desde la lista de Usuarios; lo hace quien lo puede editar (cada rol sobre los suyos). Al deshabilitarlo se cierran sus sesiones. Si es un pasador, sus jugadores también quedan frenados mientras él esté deshabilitado: no entran, no cargan y nadie les carga (ni el staff, ni repitiendo, ni de cortesía). No se los marca uno por uno: vuelven solos al habilitar al pasador.

- **Migración `20261115194736_polla_cashier_disabled_blocks_players`**:
  - `polla_create_bet` (misma firma): si el destinatario es un jugador con el pasador deshabilitado → `POLLA_CASHIER_DISABLED`. Repetir y cortesía cargan con esta función: el ticket queda en "No se repitieron".
  - `polla_revoke_player_sessions(p_cashier_id)` (nueva): cierra las sesiones activas de los jugadores del pasador y devuelve cuántas.
- **`PUT /user/:id/disabled`** (nuevo, `polla-user.route.ts`): `{ disabled }`. Mismo alcance que `PUT /user/:id` (`assertReachable`). Al deshabilitar cierra sus sesiones y, si es pasador, las de sus jugadores. `PUT /user/:id` hace lo mismo cuando la casilla de "Editar usuario" pasa a deshabilitado.
- **Sesión** (`polla-auth.repository.ts`): `getSessionUserById` trae al pasador del jugador; con el pasador deshabilitado devuelve `null`, así que la sesión y el refresh dan 401. Antes ya frenaba al propio deshabilitado, pero sus sesiones quedaban activas y revivían al habilitarlo.
- **Login** (`polla-auth.controller.ts`): el jugador con el pasador deshabilitado recibe 403 "Tu pasador está deshabilitado".
- **`GET /user/search`**: con `scope=writable` (cargar a nombre de otro) excluye deshabilitados y jugadores de pasadores deshabilitados. Sin scope (filtros) los incluye y cada opción trae `disabled` y `cashier_disabled`.
- **`GET /user/by-number/:number`**: el jugador de un pasador deshabilitado da 403.
- **`GET /user`**: cada usuario trae `cashier_disabled`.
- **`polla-errors.ts`**: mensaje de `POLLA_CASHIER_DISABLED` (403).
- **Tests pgTAP:** `200_polla_cashier_disabled` (el jugador, el staff y repetir quedan frenados; el jugador no se marca; vuelve al habilitar; `polla_revoke_player_sessions` cierra solo las de sus jugadores).

### Changed - 2026-11-15 (cortesía: dueño, capitalista, superadmin y Súper)

**Qué cambia.** Repetir de cortesía (sin cargo) tickets de una edición finalizada lo hacen dueño, capitalista, superadmin y el Súper, en toda la organización. El admin de grupo ya no. El resto sigue igual: el ticket tiene que ser de una edición finalizada (con ganadores, o desierta al procesar el último día) y se carga en una edición con la carga abierta.

- **Migración `20261115140021_polla_courtesy_staff_roles`**: `polla_create_bet` y `polla_repeat_bets` (mismas firmas) cambian quién carga sin cargo (`POLLA_FREE_BET_FORBIDDEN`): `OWNER`, `CAPITALIST`, `SUPERADMIN` y `ASSISTANT`.
- **`POST /bet/free-repeat`** (`polla-bet.route.ts`): `requirePollaRole(...POLLA_COURTESY_ROLES)`.
- **`GET /bet?view=manage&with_courtesies=true`**: la cortesía vigente de cada ticket la reciben superadmin+, el Súper y el admin de grupo (que la sigue viendo aunque ya no repita).
- **Tests pgTAP:** `110_polla_free_repeat_once` repite con el Súper y prueba los roles (dueño, capitalista y superadmin sí; admin de grupo y pasador, `POLLA_FREE_BET_FORBIDDEN`); `040_polla_bet_payment` repite sin cargo con el Súper.

### Changed - 2026-11-15 (liquidación de grupos: sin ajustes ni pagado)

- **`POST /edition_account/:editionId/group_liquidate`** (`polla-edition-account.route.ts`): ya no recibe `adjustments` ni `paid`; siempre los guarda en 0, así el total del admin es el 100% de la comisión. La base no cambia: `polla_liquidate_group_edition` sigue con la misma firma.

### Changed - 2026-11-15 (R30: dueño, capitalista, superadmin y Súper cargan hasta el sorteo)

**Qué cambia.** Los cortes por rol pasan a ser estos ("sorteo" = la hora del primer sorteo del día de inicio):

| Rol | Cargar | Editar números | Repetir | Borrar de a uno |
| --- | --- | --- | --- | --- |
| Dueño, capitalista, superadmin | sorteo | sorteo | cierre | siempre |
| Súper | sorteo | cierre | sorteo | sorteo |
| Admin de grupo, pasador | cierre | cierre | cierre | cierre |
| Jugador | cierre | - | cierre | - |

El admin de grupo, que cargaba hasta el sorteo, pasa a cortar en el cierre.

- **Migración `20261115124454_polla_staff_load_until_draw`**:
  - Funciones nuevas: `polla_edition_draw_start(polla_editions)` (hora del primer sorteo del día de inicio), `polla_edition_load_close(polla_editions)` (cierre de carga, con tope en el primer sorteo), `polla_edit_cutoff(polla_editions, rol)` y `polla_repeat_cutoff(polla_editions, rol)`.
  - `polla_load_cutoff` (cargar, y borrar para los que no son superadmin+): `OWNER`, `CAPITALIST`, `SUPERADMIN` y `ASSISTANT`, la hora del sorteo; el resto (`ADMIN` incluido), el cierre de carga. Con eso cambian también `polla_can_load`, `polla_loadable_editions` y `polla_create_bet`.
  - `polla_assert_bet_writable`: editar números usa `polla_edit_cutoff` (superadmin+ hasta el sorteo; el resto, el Súper incluido, hasta el cierre); borrar sigue con `polla_load_cutoff`.
  - `polla_editions_load_state` (se borra y se vuelve a crear): suma `can_edit`.
  - `polla_repeat_bets`: agrega el corte de `polla_repeat_cutoff` (`POLLA_LOAD_LIMIT_EXCEEDED`).
  - `polla_loadable_editions`: cada edición suma `can_repeat` (si el rol todavía repite).
  - `polla_liquidate_edition_accounts` y `polla_edition_account_list`: la liquidación por edición se sigue habilitando desde el cierre de carga (antes tomaban el corte del dueño, que ahora es la hora del sorteo). Lo que el staff cargue entre el cierre y el sorteo aparece como diferencia al volver a liquidar.
  - `polla_unpaid_bets_summary` y `polla_delete_unpaid_bets` no cambian: siguen cortando en el cierre.
- **`GET /edition?loadable=true`** (`polla-edition.repository.ts`, `polla-edition.route.ts`): devuelve `can_repeat` en cada edición.
- **Acciones de cada jugada** (`polla-bet.route.ts`): `can_edit` sale de `can_edit` de la base (el Súper borra hasta el sorteo, pero edita hasta el cierre); `can_delete`, de `can_load`.
- **Tests pgTAP:** `130_polla_load_cutoff_all_roles` y `030_polla_create_bet_regression` pasan a la regla nueva; `190_polla_staff_load_until_draw` prueba repetir, `can_repeat` y la liquidación desde el cierre.

### Changed - 2026-11-14 (la cuenta corriente se liquida por edición)

**Qué se reemplaza.** La cuenta corriente de Polla deja de liquidarse por rango de días y pasa a liquidarse por edición. Cada edición es estanca: tiene sus movimientos, sus liquidaciones repetibles con aviso de diferencias, la marca de liquidada, la cuenta del grupo, sus gastos y sus reportes. Lo ya liquidado por días queda solo para consultar.
**Por qué.** Con dos ediciones solapadas (la regular y la especial, los mismos días) la cuenta por días las mezclaba. Por edición, los tickets y los movimientos de una no aparecen en la otra.

- **Migración `20261114140711_polla_edition_accounts`**:
  - Tablas nuevas, con RLS y permisos solo para `service_role`: `polla_edition_account_movements` (cobros, pagos y reclamos de un pasador en una edición, con borrado lógico), `polla_edition_liquidations` (foto de cada liquidación de un pasador; la fila más nueva de cada par edición/pasador es la vigente) y `polla_group_edition_accounts` (cuenta del grupo por edición).
  - Tipo `polla_account_movement_type_enum` (`COLLECTION`, `PAYMENT`, `CLAIM`).
  - `polla_editions` suma `account_by_edition`, `liquidated_at` y `liquidated_by`. `polla_org_expenses` suma `polla_edition_id`.
  - Funciones del corte: `polla_cashier_last_liquidation`, `polla_edition_has_unliquidated_days` y `polla_edition_account_cutover`. Triggers que validan los movimientos y los gastos por edición (`POLLA_EDITION_NOT_FOUND`, `POLLA_EDITION_ACCOUNT_DISABLED`, `POLLA_ACCOUNT_USER_NOT_CASHIER`).
  - **La cuenta por días queda solo para consultar** (`polla_current_accounts` y `polla_group_accounts` no cambian más):
    - `polla_recalculate_accounts_on` pasa a devolver 0: procesar un resultado ya no la toca. Se mantiene la firma porque `polla_process_results_and_accounts` y `polla_define_edition_day` la siguen llamando.
    - `polla_refresh_current_account_row` no hace nada: cargar o borrar un ticket (`polla_create_bet`, `polla_delete_bet`, `polla_delete_unpaid_bets`) o borrar una edición (`polla_delete_edition`) ya no recalcula la fila del día.
    - `polla_calculate_current_account`, `polla_recalculate_open_period`, `polla_update_current_account_recompute`, `polla_cascade_current_account_from_date` y `polla_liquidate_group` responden `POLLA_DAILY_ACCOUNT_READ_ONLY`, con las mismas firmas. El bloque `-- ROLLBACK:` dice de qué migración sale la definición anterior de cada una.
  - **Historial por fechas sin los gastos por edición:** `polla_current_account_daily_totals` y `polla_group_account_preview` suman solo los gastos con `polla_edition_id IS NULL` (un gasto por edición lleva la fecha del día en que se cargó).
  - Índice `idx_polla_bets_edition_cashier_deducted` (`polla_bets (polla_edition_id, cashier_polla_user_id) WHERE deducted_on IS NOT NULL`): la cuenta por edición encuentra las borradas de la edición sin recorrer las de todas.
- **Migración `20261114141228_polla_edition_account_functions`**: `polla_edition_account_base`, `polla_edition_account_rows` (cálculo en vivo desde tickets y movimientos), `polla_liquidate_edition_accounts` (guarda la foto por pasador y avisa las diferencias con la liquidación anterior; calcula la cuenta una sola vez por llamada, así un ticket que cambia en el medio no deja el aviso y la foto en desacuerdo), `polla_set_edition_liquidated`, `polla_edition_account_list`, `polla_edition_account_totals` y `polla_user_edition_accounts`. Fórmulas: `pass = bets_pass - deleted_pass + reclamos positivos`; `cashier_commission = ROUND(pass * fee / 100, 2)`; `subtotal = pass - comisión + reclamos negativos`; `total = subtotal - cobros + pagos`. Sin premios, sin deje, sin `bills` y sin saldo anterior.
- **Migración `20261114150000_polla_group_edition_accounts`**: `polla_group_edition_account_preview` y `polla_liquidate_group_edition`. El subtotal de un pasador queda en el grupo de su liquidación, aunque después cambie de grupo. El % del admin se redondea a 2 decimales antes de calcular la comisión (es lo que se guarda).
- **Script `api/supabase/scripts/polla_edition_account_cutover_preview.sql`** (solo lectura, fuera de `migrations/`): las ediciones que pasan a liquidarse por edición y, por edición y pasador, el pase ya liquidado por días y el reclamo negativo sugerido. Ver las notas de migración.
- **Módulo nuevo `api/src/polla/edition-account`**, montado en `/edition_account` (`GET /`, `/mine`, `/totals`, `/group_accounts`, `/:editionId/accounts`, `/:editionId/movements`, `/:editionId/group_previews`; `POST /:editionId/liquidate`, `/:editionId/movements`, `/:editionId/group_liquidate`; `PUT /:editionId/liquidated`, `/movements/:id`; `DELETE /movements/:id`). Solo valida rol y organización y llama a las RPC. Escriben dueño, capitalista y superadmin; el admin de grupo no entra.
- **Pasador:** ve solo las ediciones donde el staff ya lo liquidó (`/mine`; `/:editionId/accounts` y `/:editionId/movements` devuelven 404 en las otras). No ve ediciones en carga ni sin liquidar.
- **Gastos (`/expense`)**: `GET` filtra por `polla_edition_id`; `POST` exige `polla_edition_id`; `DELETE` de un gasto por fecha queda prohibido. Los gastos viejos por fecha se ven en el historial y no se borran. El `GET` por fecha (historial) trae solo los gastos por fecha, no los por edición cargados ese día.
- **`GET /bet?deducted_only=true`**: devuelve solo los tickets borrados con descuento.
- **`polla-errors.ts`**: `POLLA_EDITION_ACCOUNT_DISABLED`, `POLLA_EDITION_LOAD_OPEN`, `POLLA_EDITION_LIQUIDATION_EMPTY`, `POLLA_ACCOUNT_USER_NOT_CASHIER`, `POLLA_EDITION_LIQUIDATION_SOURCE_INVALID` y `POLLA_DAILY_ACCOUNT_READ_ONLY` (403, "La cuenta por días quedó solo para consultar").
- **Tests pgTAP:** `170_polla_edition_account_cutover` (también: cargar y borrar tickets o borrar una edición no cambian `polla_current_accounts`, por cantidad y md5; el historial no suma gastos por edición), `175_polla_edition_liquidation` (también: el premio no entra en la cuenta, el `old.total` del aviso y `kept_previous_tickets` con el viejo) y `180_polla_group_edition_account` (también: % redondeado). El `160` queda reservado.
  - `065_polla_delete_unpaid_bets_staff`: la baja entra en Borradas de la edición y la fila por días no cambia; calcular por días responde `POLLA_DAILY_ACCOUNT_READ_ONLY`.
  - `070_polla_prizes_out_of_account`: se reescribe. Lo guardado por días (con el premio de un día liquidado antes de R18) no cambia y cada función que escribía por días responde `POLLA_DAILY_ACCOUNT_READ_ONLY`.

**Regla del corte (la migración la aplica una vez).**
- Quedan **por días** (`account_by_edition = FALSE`, solo consulta) las ediciones con `end_date < polla_today()` y sin días sin liquidar.
- Pasan **por edición** las ediciones en carga o sorteo, las terminadas con tickets cargados (o borrados con descuento) después de la última liquidación por días de su pasador, y las de pasadores que nunca se liquidaron.
- No hay exclusión automática de tickets ya liquidados por días: una edición en carga o sorteo pasa entera a por edición aunque parte de sus tickets ya se hayan liquidado por días. Eso se ajusta a mano (decisión del 14/11; ver abajo).

**Notas de migración (cambios que rompen).**
- **Los cobros, pagos y reclamos ya cargados en días sin liquidar NO se migran.** Hay que volver a cargarlos a mano en cada edición que pasa a liquidarse por edición.
- **Antes de aplicar**, correr `api/supabase/scripts/polla_edition_account_cutover_preview.sql` (solo lectura; el encabezado dice cómo) en develop y en prod. La parte 1 lista las ediciones que pasan a liquidarse por edición; la parte 2, por edición y pasador, el pase que ya se liquidó por días (`pase_ya_liquidado`), su comisión (`comision_ya_liquidada`) y el `reclamo_sugerido`.
- **Ajuste a mano con un "Reclamo" negativo:** después de aplicar y **antes de liquidar** cada edición de la parte 2, cargar en Cuenta corriente > Pasadores > la edición > el pasador > Movimientos un "Reclamo" por `reclamo_sugerido` = −(pase ya liquidado − comisión ya liquidada). Va neto de la comisión porque la cuenta por edición calcula la comisión sobre el pase, que un reclamo negativo no baja: con el pase completo, el pasador cobraría dos veces la comisión de esos tickets.
- **Clientes:** `POST /expense` exige `polla_edition_id` en lugar de `date`.

- **Borrar un grupo mira las ediciones (`polla_delete_group`, redefinida en `20261114150000_polla_group_edition_accounts`)**: ya no mira la cuenta por días (historia congelada). Además de no tener jugadas en ediciones en juego, en cada edición por edición donde el grupo tiene algo: sus pasadores con movimiento tienen que estar liquidados (`POLLA_GROUP_CASHIERS_PENDING`, la misma regla de `pending_cashiers` de la vista previa) y, si hay algo para liquidar (subtotal o gastos distintos de cero), la cuenta del grupo tiene que existir y estar al día; una cuenta desactualizada también bloquea (`POLLA_GROUP_ACCOUNT_OPEN`). Solo examina las ediciones donde el grupo puede tener algo. El `-- ROLLBACK:` de la migración indica restaurar la función desde `20261021233443_polla_group_accounts.sql`. Los mensajes de esos dos errores en `polla-errors.ts` pasan a hablar de ediciones. Tests en `180_polla_group_edition_account.test.sql`.

### Removed - 2026-11-14 (la cuenta corriente se liquida por edición)

- **Rutas de escritura por días**, sin dejar respondiendo error: `current_account` (calcular, liquidar, masivo y `PUT :id`) y `group_account` (vistas previas y liquidar). Las de lectura siguen para el Historial por fechas.
- Del repositorio de `polla-current-account` salen los métodos que solo usaban esas rutas.

### Fixed - 2026-11-12 (R18: un día liquidado no vuelve a sumar premios)

- **Migración `20261112054358_polla_liquidated_days_keep_prizes`**: `polla_calculate_current_account` y `polla_update_current_account_recompute` dejan de sacar los premios de las jugadas para los días ya liquidados. Ahora conservan el `successes` guardado de la fila: los liquidados antes de R18, con su premio; los de después, en 0.
  - **Antes:** si se reprocesaba un resultado de un día liquidado después de R18 que tenía ganadores, el recálculo metía el premio en esa fila y le cambiaba el subtotal y el saldo.
- **Test pgTAP `070`**:
  - el caso de un día liquidado antes de R18 parte de la fila guardada;
  - suma el caso de un día liquidado después de R18, que al recalcularse sigue sin premio. Con las funciones viejas, esos 3 casos fallan.

### Changed - 2026-11-12 (R26, ajuste: mínimo de aciertos editable)

- **Migración `20261112051924_polla_min_hits_editable`**: `polla_update_edition` deja cambiar `min_winning_hits` con resultados cargados y también con ganadores, mientras no haya ningún premio pagado (`POLLA_EDITION_PRIZE_PAID_LOCKED`).
  - **Edición terminada** por la escalera o desierta: se vuelve a procesar el último día (`polla_process_edition_hits`) y se recalculan ganadores, premios y estado.
  - **Terminada por un 10:** no cambia nada.
  - **En juego:** solo se guarda el número.
  - **Con ganadores**, el resto sigue fijo.
  - Para corregir un mínimo cargado mal al crear la especial.
- **`polla-errors.ts`**: mensajes nuevos de `POLLA_EDITION_HAS_WINNERS_LOCKED` y `POLLA_EDITION_DRAWS_LOCKED`, y error nuevo `POLLA_EDITION_PRIZE_PAID_LOCKED`.
- **Tests pgTAP**:
  - `150_polla_min_hits_editable`, nuevo (17 casos);
  - el `020` pasa a esperar que el mínimo se pueda cambiar con ganador.

### Added - 2026-11-11 (R28: orden de las quinielas)

- **Migración `20261111223835_polla_lottery_order`**:
  - normaliza `polla_lotteries."order"` a 1..N por organización, conservando el orden que se veía;
  - una quiniela nueva va al final (trigger);
  - `polla_reorder_lotteries(org, ids[])` reordena de forma atómica;
  - `polla_lottery_positions(org)` da la posición y la etiqueta "1 - Nacional";
  - `polla_edition_with_draws` suma `lottery_position` y `lottery_label`, ordenados por turno y después por posición.
  - Nada hardcodeado: el orden lo define cada organización.
- **`GET /lottery`** suma `position` y `label`. **`PUT /lottery/order`** es nuevo (dueño, capitalista, superadmin). **`GET /result`** suma `lottery_position` y `lottery_label`. El helper nuevo es `lottery-positions.ts`.
- **Test pgTAP `140_polla_lottery_order`** (14 casos).

### Changed - 2026-11-11 (R30: el cierre de carga rige para todos los roles)

- **Migración `20261111223515_polla_load_cutoff_all_roles`**:
  - **`polla_load_cutoff`:**
    - dueño, capitalista, superadmin, Súper, pasador y jugador cortan en el cierre de carga;
    - el admin de grupo corta a la hora del primer sorteo;
    - para todos, el tope duro es el primer sorteo del día de inicio (`LEAST`), aunque el cierre esté mal configurado;
    - ya no hay roles sin corte.

    Antes, superadmin y superiores cargaban hasta el último día, con los sorteos en curso.
  - **`polla_assert_bet_writable`:**
    - superadmin y superiores editan números solo hasta el cierre, pero siguen borrando siempre (para corregir);
    - el resto, hasta su corte.
- **`GET /bet` (acciones)**: superadmin y superiores tienen `can_edit` solo con la carga abierta y `can_delete` siempre. `buildActionContext` mira los cortes también para ellos.
- **Test pgTAP `130_polla_load_cutoff_all_roles`** (19 casos): carga, repetición, edición y borrado por rol, después del cierre y con el sorteo en curso.

### Added - 2026-11-11 (R29: inicio de carga)

- **Migración `20261111223001_polla_load_start`**:
  - **Columnas nuevas:** `polla_editions.load_start_date` y `load_start_time` (Argentina). Las ediciones existentes toman su fecha de creación; si se crearon después de su propio cierre, un minuto antes del cierre. Sin dato, por defecto es ahora.
  - **Trigger `validate_polla_edition_load_limit`:** valida además que el inicio sea anterior al cierre (`POLLA_LOAD_START_AFTER_LIMIT`).
  - **Funciones de carga:**
    - `polla_load_start(edition)` es nueva;
    - `polla_can_load` da falso antes del inicio, así que nadie carga ni repite antes (también las ofrece así `polla_loadable_editions`);
    - `polla_editions_load_state` suma `load_start` y `load_started`.
  - **Alta y edición:** `polla_create_edition` (sin inicio, ahora) y `polla_update_edition` reciben los dos campos. Con ganador no se cambian.
- **`POST /bet`, `/bet/repeat` y `/bet/free-repeat`**: antes del inicio responden 403 "La carga de esta edición abre el DD/MM a las HH:mm" (`assertLoadStarted`). La base lo vuelve a frenar.
- **`polla-errors.ts`**: `POLLA_LOAD_START_AFTER_LIMIT`.
- **Tests pgTAP**:
  - `120_polla_load_start`, nuevo (12 casos);
  - `060` y `065`, que mueven también el inicio al simular el cierre vencido.

### Changed - 2026-11-11 (R33: cortesía una sola vez por ticket)

- **Migración `20261111222341_polla_free_repeat_once`**:
  - **Trigger `trg_polla_free_repeat_once`** (BEFORE INSERT en `polla_bets`), con dos reglas:
    - un ticket no puede tener dos cortesías (repeticiones sin cargo) vigentes: `POLLA_BET_ALREADY_COURTESY`;
    - una cortesía no se repite de cortesía: `POLLA_FREE_REPEAT_OF_COURTESY`.
  - El trigger bloquea la fila del ticket original, así dos repeticiones a la vez no generan dos cortesías.
  - **`polla_bet_courtesy(bet_id)`:** devuelve la cortesía vigente de un ticket.
  - **`polla_repeat_bets`:** controla lo mismo antes de crear, y en `skipped[]` devuelve `courtesy` (ticket y edición de la cortesía que ya existe).
  - **Corregir una cortesía:** se borra y se vuelve a repetir. Las duplicadas de antes quedan como están, pero no suman otra.
- **`GET /bet` (Administrar)**: `with_courtesies=true` devuelve `courtesies` (la cortesía vigente de cada ticket listado) en lugar de `free_repeats` (el conteo). `getFreeRepeatCounts` pasa a ser `getCourtesies`.
- **Test pgTAP `110_polla_free_repeat_once`** (14 casos).

### Added - 2026-11-11 (R25: test del total de la edición)

- **pgTAP `100_polla_daily_sales_edition_total`**: `polla_daily_sales` con la edición sola, que es el total de "Ventas del día", coincide con la suma de sus días de carga.
  - Coincide en monto y en cantidad, grupo por grupo y para un pasador.
  - No entran la repetida sin cargo, la borrada ni lo de otra edición superpuesta.
  - El día sin edición suma todas las ediciones.
  - R25 ya estaba hecho: solo faltaba este test.

### Changed - 2026-11-11 (R14: Eliminar impagos también para el staff)

- **Migración `20261111214856_polla_delete_unpaid_bets_staff`**:
  - `polla_unpaid_bets_summary` y `polla_delete_unpaid_bets` reciben `p_cashier_id` (cuarto parámetro, opcional).
  - Los usan el pasador, el admin de grupo, el superadmin, el capitalista y el dueño. El Súper y el jugador reciben `POLLA_UNPAID_DELETE_FORBIDDEN`.
  - El pasador borra lo imputado a él, como antes. El staff tiene que elegir pasador y/o jugador; si no elige, recibe `POLLA_UNPAID_DELETE_TARGET_REQUIRED`. El admin solo puede elegir dentro de su grupo; si no, recibe `POLLA_USER_OTHER_GROUP`.
  - La función nueva `polla_unpaid_bets_scope` resuelve el alcance de cada rol.
  - El corte es el cierre de carga para todos.
  - Cada baja se descuenta según la última liquidación de su propio pasador, y se refresca la fila de Borradas de cada pasador tocado.
  - Pedido del cliente en la revisión del 10/11.
- **`GET /bet/unpaid-summary` y `DELETE /bet/unpaid`**: aceptan `cashier_polla_user_id`. El guard pasa a `CASHIER` + `POLLA_ADMIN_ROLES`.
- **`polla-errors.ts`**: `POLLA_UNPAID_DELETE_FORBIDDEN` y `POLLA_UNPAID_DELETE_TARGET_REQUIRED` reemplazan a `POLLA_UNPAID_DELETE_ONLY_CASHIER`.
- **Tests pgTAP**:
  - `060` ajusta los dos casos de quién puede borrar.
  - `065`, nuevo, cubre al staff: alcance por grupo, Súper, pasador ajeno, pasador o jugador obligatorio, liquidado hoy → mañana, Borradas, conteo de la edición y corte.

### Changed - 2026-11-11 (R19: admin en Premios)

- **`GET /polla/private/prize`**: cada premio trae `admin_name`, el admin vigente del grupo del pasador (cada grupo tiene uno solo). `PollaPrizeRepository.getGroupAdmins` lo busca en una segunda consulta por los grupos de la página. Es `null` si el pasador no tiene grupo o el grupo no tiene admin.
  - El cliente pidió el 6/11 ver el administrador además del grupo, el pasador y el jugador.

### Changed - 2026-11-06 (R21: el pasador ve los premios de sus jugadores)

- **`GET /polla/private/prize`**: cada rol ve su alcance, validado en el backend (`pollaPrizeScope` del helper).
  - Superadmin+ ve toda la organización.
  - El admin ve su grupo, sin tildar.
  - El pasador ve lo imputado a él (lo suyo y lo de sus jugadores) y si está pagado.
  - El jugador ve sus tickets sin lo pagado (`prize_paid_*` y los totales de pagado en `null`).
  - El Súper no entra (403).
- Los totales son del alcance de quien mira. El cartel público de ganadores no cambia.
- Sin migración.

### Added - 2026-11-06 (R20: premio pagado / no pagado)

#### Migración `20261106100000_polla_prize_paid.sql`
- `polla_bets` suma `prize_paid_at` y `prize_paid_by`.
- **`polla_mark_prize_paid(actor, bet)`** (nueva): tilda el premio como pagado y guarda quién y cuándo.
  - Solo el dueño, el capitalista y el superadmin de la organización (`POLLA_PRIZE_PAY_FORBIDDEN`).
  - Solo ganadoras (`POLLA_PRIZE_NOT_WINNER`).
  - Una vez tildado no se vuelve a marcar ni se destilda (`POLLA_PRIZE_ALREADY_PAID`).
- Sin CHECK contra `winner`: si una corrección anula a un ganador ya pagado, el reproceso no falla por eso.
- Rollback comentado al final del archivo.

#### Endpoints
- **`POST /polla/private/prize/:betId/paid`** (nuevo, superadmin+).
- **`GET /polla/private/prize`**:
  - `paid=true|false` filtra pagados o pendientes.
  - Cada premio trae `prize_paid_at` y `prize_paid_by_name`.
  - Los totales (`count`, `amount`, `paid_count`, `paid_amount`, `pending_amount`) son de toda la edición.

#### Tests
- **`080_polla_prize_paid.test.sql`** (9): no marcan el Súper, el pasador ni otra organización; solo ganadoras; queda quién y cuándo; no se vuelve a marcar.

### Added - 2026-11-06 (R19: sección Premios)

- **`GET /polla/private/prize?polla_edition_id`** (nuevo, `polla/prize/`): los tickets ganadores vigentes de la edición, con grupo, pasador, jugador o cliente, identificador, número de ticket, aciertos, día y monto. Devuelve también la cantidad y el total. Lo leen el dueño, el capitalista y el superadmin (`POLLA_API_ROLES.readPrizes`). Salen de la generación de ganadores que ya existe.
- Sin migración.

### Changed - 2026-11-06 (R18: premios fuera de la cuenta corriente)

#### Migración `20261106090000_polla_prizes_out_of_account.sql`
- **`polla_calculate_current_account`** y **`polla_update_current_account_recompute`**: desde el período abierto (el día siguiente a la última liquidación de cada pasador), los premios ya no restan en el subtotal ni en el saldo, y `successes` queda en 0. La cuenta corriente queda con el pase de jugadas, las borradas, los reclamos, los cobros y los pagos. "Pagos" sigue igual: es lo que se le transfiere al pasador.
- Los días ya liquidados no cambian: conservan sus premios aunque se recalculen, por ejemplo al corregir un resultado viejo.
- Al aplicarse, recalcula el período abierto de cada organización (`polla_recalculate_open_period`), como "Actualizar".
- No se borra nada: los premios siguen en `polla_bets` (ganadoras) y pasan a la sección Premios (R19).
- Rollback comentado al final del archivo.

#### Tests
- **`070_polla_prizes_out_of_account.test.sql`** (9): en el período abierto el premio no figura ni resta en el subtotal ni en el saldo, tampoco al editar el día; un día ya liquidado conserva su premio al recalcularse y al editarse.

### Changed - 2026-11-05 (R11: el Súper solo carga y administra jugadas)

- Los guards salen de la matriz de acceso de `helper/polla/config/access.config.ts` (`POLLA_API_ROLES`), la misma que usan el menú y las rutas de polla-web.
- El Súper (ASSISTANT) recibe 403 en:
  - **`GET /polla/private/bet`** sin `view=manage` ni `export` (Jugadas, su PDF y lo que lee la cuenta corriente). Administrar jugadas y su PDF siguen igual.
  - **`GET /polla/private/bet/check/:ticket`** (Revisar ticket).
  - **`GET /polla/private/bet/sales`**: el guard de la ruta reemplaza los dos chequeos dentro del handler (jugador y Súper).
  - **`GET /polla/private/result`** y **`GET /result/:id`** (Resultados).
- Sin migración.

### Changed - 2026-11-05 (R10: fecha, hora y estado del ticket para todos)

- **`GET /polla/private/bet`** (proyección pública del pasador, el jugador y el Súper): suma `created_at`, la fecha y hora reales de carga. El estado de pago sigue las reglas de R13: solo lo ve quien cobra la jugada.
- Sin migración.

### Added - 2026-11-05 (R14: borrar tickets impagos de una vez)

#### Migración `20261105150000_polla_delete_unpaid_bets.sql`
- **`polla_delete_unpaid_bets(actor, edición, jugador?)`** (nueva): el pasador borra de una vez sus tickets en Debe de la edición, o los de un jugador suyo. Toca solo lo imputado a él y nunca borra ganadoras.
  - Corte: el mismo que el borrado de a uno, hasta el cierre de carga de la edición para el pasador (`POLLA_LOAD_LIMIT_EXCEEDED`).
  - La baja se descuenta del pase hoy, o al día siguiente si su cuenta ya se liquidó hoy (Borradas, como `polla_delete_bet`).
  - Descuenta los tickets y lo recaudado de la edición y refresca la fila de la cuenta corriente.
- **`polla_unpaid_bets_summary(actor, edición, jugador?)`** (nueva): cuántos y cuánto se borrarían, cuántas ganadoras en Debe quedan afuera y si la carga sigue abierta.
- Solo el pasador (`POLLA_UNPAID_DELETE_ONLY_CASHIER`).
- Rollback comentado al final del archivo.

#### Endpoints
- **`GET /polla/private/bet/unpaid-summary?polla_edition_id&polla_user_id?`** y **`DELETE /polla/private/bet/unpaid?polla_edition_id&polla_user_id?`** (nuevos, solo pasador). Van antes de `/:id`.

#### Tests
- **`060_polla_delete_unpaid_bets.test.sql`** (16): solo el pasador; el resumen (cantidad, monto y ganadoras que no se borran); borrar los de un jugador y después el resto; lo pagado, las ganadoras y lo de otro pasador no se tocan; Borradas con fecha de hoy; la edición descuenta; pasado el cierre no se borra.

### Added - 2026-11-05 (R13: marcar tickets en Debe como pagados)

#### Migración `20261105140000_polla_mark_bets_paid.sql`
- **`polla_mark_bets_paid(actor, bet_ids?, edition?, user?)`** (nueva): pasa a Pagado, en efectivo, esos tickets o todos los impagos de un jugador en una edición. Guarda quién cobró y cuándo. Solo Debe → Pagado: las que ya estaban pagadas no se tocan y no hay vuelta atrás.
- **`polla_bet_in_payment_scope(actor, bet)`** (nueva): el alcance de quien cobra. El pasador cobra lo imputado a él; el admin, su grupo; el Súper y superadmin+, la organización; el jugador, nada. Si un ticket pedido está fuera del alcance, no se marca ninguno (`POLLA_BET_OUT_OF_SCOPE`).
- Rollback comentado al final del archivo.

#### Endpoints
- **`PATCH /polla/private/bet/payment`** (nuevo, staff y pasador): `{polla_bet_ids}` o `{polla_edition_id, polla_user_id}`. Devuelve `{updated, amount}`.
- **`GET /polla/private/bet`**: filtro `payment_status` (`OWED` = impagos).
- Cada jugada trae `can_mark_paid`: está en Debe y el usuario la cobra.
- La proyección pública (pasador y Súper) trae `payment_status` de lo que cobra quien mira. El jugador y los demás pasadores reciben `null`.
- Errores nuevos: `POLLA_PAYMENT_FORBIDDEN` y `POLLA_PAYMENT_TARGET_REQUIRED`.

#### Tests
- **`050_polla_mark_bets_paid.test.sql`** (15): el jugador no marca; el pasador y el admin no salen de su alcance, y si falla uno no se marca ninguno; queda pagado en efectivo con quién lo cobró; no se vuelve a marcar; todos los impagos de un jugador, con su monto; el Súper en toda la organización.

### Added - 2026-11-05 (R04: cerrar ticket con Efectivo o Debe)

#### Migración `20261105130000_polla_bet_payment_status.sql`
- Enums `polla_payment_status_enum` (`PAID`, `OWED`) y `polla_payment_method_enum` (`CASH`). QR o transferencia se suman después con `ALTER TYPE ... ADD VALUE`.
- `polla_bets` suma `payment_status` (por defecto `PAID`), `payment_method`, `paid_at` y `paid_by`, con `polla_bets_payment_check`: una en Debe no tiene medio ni cobro. Índice `idx_polla_bets_edition_owed` para los impagos de una edición.
- Backfill: las jugadas existentes quedan pagadas en efectivo, cobradas al cargarse (`paid_at = created_at`) por quien las cargó (`paid_by = created_by`). Las repetidas sin cargo, sin medio.
- **`polla_create_bet`** recibe `p_payment_status`. El jugador carga siempre en Debe, sin elegir; lo repetido sin cargo queda pagado; el resto elige, y si no manda nada queda en Efectivo. Si queda pagada, guarda medio, hora y quién cobró.
- **`polla_repeat_bets`** recibe `p_payment_status` para todo el lote.
- Una jugada en Debe entra al sorteo y al pase como cualquier otra: la cuenta corriente no cambia.
- Rollback comentado al final del archivo.

#### Endpoints
- **`POST /polla/private/bet`** y **`POST /bet/repeat`**: `payment_status` opcional (`PAID` | `OWED`).

#### Tests
- **`040_polla_bet_payment.test.sql`** (17): Efectivo, sin elegir, Debe (sin cobro y en el pase), el jugador forzado a Debe, el lote repetido con su pago y lo repetido sin cargo pagado.

### Added - 2026-11-05 (R26: polla especial con varios sorteos y mínimo de aciertos)

#### Migración `20261105090000_polla_edition_draws_min_hits.sql`
- **`polla_edition_draws`** (nueva): los sorteos (quiniela × turno) de cada edición, de 1 a N. Las ediciones que ya existían quedan con su par. `polla_editions.polla_lottery_id` / `polla_schedule_id` pasan a ser el **sorteo principal**, el de horario más temprano: con él se siguen calculando el corte de carga (`polla_load_cutoff`) y el control del cierre (`validate_polla_edition_load_limit`), sin cambios. Un trigger (`trg_polla_edition_principal_draw`) agrega el principal a los sorteos en cada alta, también si llega por un insert directo de la API anterior durante el despliegue.
- **`polla_editions.min_winning_hits`** (1 a 10, por defecto 10 = regular).
- **`polla_edition_forced_days`** (nueva): días que el admin definió "con lo cargado". Backfill: las ediciones que ya cerraron sin ganador procesando un último día sin resultado quedan con ese día definido, para que reprocesar un día anterior no las vuelva a poner en juego.
- **Regla de premio** (`polla_process_edition_hits(edición, fecha)`):
  - Los aciertos del día suman todos los sorteos de la edición, contando repetidos (si el 32 sale en dos quinielas y está jugado dos veces, son dos aciertos).
  - Si alguien completa 10, ganan los que completaron 10 el primer día en que pasó y la edición termina ahí (como antes).
  - Si se llega al último día sin nadie en 10, ganan los que tienen más aciertos (9, si no 8, ...) siempre que lleguen al mínimo. Si nadie llega, queda desierta.
  - Un día define ganadores solo con todos sus sorteos cargados, o si se definió con lo cargado. La respuesta suma `winner_hits`, `min_winning_hits`, `pending_date`, `missing_date` y `missing_draws`.
  - El pozo (más el sorpresa) se reparte en partes iguales.
  - **Cambio en la regular**: procesar el último día sin su resultado ya no la cierra sin ganador. Queda en juego y avisa que falta el sorteo (se puede definir con lo cargado).
- **`polla_process_results_and_accounts`** procesa las ediciones que tienen algún sorteo del turno. El recálculo de cuentas pasa a `polla_recalculate_accounts_on(org, fechas)`.
- **`polla_define_edition_day(edición, fecha, actor)`** (nueva): "Definir con lo cargado". Guarda quién lo definió, reprocesa el día y recalcula la cuenta corriente.
- **`polla_create_edition(org, payload, draws)`** (nueva): alta atómica con sus sorteos. Valida que sean de la organización y no estén borrados.
- **`polla_update_edition`** acepta `draws` y `min_winning_hits`. Con resultados cargados no se cambian sorteos, mínimo ni inicio (`POLLA_EDITION_DRAWS_LOCKED`); con ganador, solo el nombre. Si llegan `polla_lottery_id`/`polla_schedule_id` sueltos (la API anterior), valen como el único sorteo de una edición que tiene uno solo.
- **`polla_loadable_editions`** devuelve cada edición con `draws`. Auxiliares nuevas: `polla_edition_with_draws`, `polla_edition_missing_draws`, `polla_edition_day_complete`, `polla_is_edition_winner` y `polla_parse_edition_draws`.
- Rollback comentado al final del archivo. Antes de volver atrás hay que borrar las especiales.

#### Endpoints
- **`POST /polla/private/edition`**: recibe `draws` (`[{polla_lottery_id, polla_schedule_id}]`, al menos uno y sin repetir) y `min_winning_hits` (opcional) en lugar de `polla_lottery_id`/`polla_schedule_id`. Llama a `polla_create_edition`.
- **`PUT /polla/private/edition/:id`**: `draws` y `min_winning_hits` opcionales.
- **`GET /polla/private/edition`** y **`GET /:id`**: cada edición trae `draws` (embed de `polla_edition_draws`).
- **`POST /polla/private/result/define`** (nuevo, superadmin+): `{polla_edition_id, date}`. "Definir con lo cargado"; responde igual que `/process`.
- **`GET /polla/private/bet/check/:ticket`**: la edición trae `draws` y `min_winning_hits`.
- Errores nuevos: `POLLA_EDITION_DRAWS_REQUIRED`, `POLLA_EDITION_DRAW_INVALID`, `POLLA_EDITION_DATE_OUT_OF_RANGE` y `polla_editions_min_winning_hits_check`. `POLLA_EDITION_DRAWS_LOCKED` habla de sorteos y mínimo.

#### Tests
- **`020_polla_prize_rule.test.sql`** (57): alta con sorteos y principal; ganadores de 10, solo de 9, solo de 8 (con sorpresa) y nadie con 8 (desierta); corte por 10 el primer día; multiconjunto entre quinielas; día incompleto que no define; "Definir con lo cargado"; un 10 con el día incompleto que espera al resto; la regular sin escalera; bloqueos de cambios.
- **`030_polla_create_bet_regression.test.sql`** (16): regresión de la carga (R05, R07, R08) y la numeración (R09) con una especial de varios sorteos. El admin carga hasta el sorteo más temprano.

### Changed - 2026-11-05 (R27: dos ediciones en la misma semana)

#### Migración `20261105080000_polla_overlapping_editions.sql`
- Se borra el constraint `no_overlapping_polla_editions`: dos ediciones de la misma quiniela y turno pueden cubrir los mismos días (por ejemplo, la regular y la especial del sábado). Cada ticket ya estaba atado a su edición.
- **`polla_process_edition_hits(p_edition_id, p_date)`** reemplaza a `polla_process_edition_hits(org, quiniela, turno, fecha)`, que buscaba "la" edición del sorteo y con dos solapadas procesaba una sola. La regla de premio no cambia.
- **`polla_process_results_and_accounts`** procesa todas las ediciones del turno que cubren el día, cada una con sus tickets y su pozo. Si una edición se saltea, la respuesta trae igual su `polla_edition_id`.
- Rollback comentado al final del archivo. Volver a crear el constraint falla si ya hay ediciones solapadas.

#### Endpoints
- **`GET /polla/private/bet/sales`**: acepta `date` y `polla_edition_id` juntos (las ventas de ese día en esa edición). Con `polla_edition_id` solo sigue trayendo el total de la edición, y con `date` solo (o nada), el día en todas.
- Se saca el mensaje de `no_overlapping_polla_editions` de `polla-errors.ts`.

#### Tests
- **`supabase/tests/database/010_polla_overlapping_editions.test.sql`**: dos ediciones solapadas de la misma quiniela y turno; un mismo sorteo procesa las dos y cada una reparte su pozo entre sus tickets.

### Added - 2026-11-05 (Polla: tests de base de datos con pgTAP)

- **`supabase/tests/database/`**: tests pgTAP de las reglas de Polla en SQL. Se corren con `npx supabase test db` contra el Supabase local (ver `supabase/tests/README.md`). Cada archivo corre en una transacción que termina en `ROLLBACK` y crea sus propios datos.
- **`000_polla_smoke.test.sql`**: humo que verifica que estén las tablas y funciones que usan los demás tests.
- Sin migración. La CI todavía no corre estos tests: necesitan Docker con el Supabase local.

### Changed - 2026-11-04 (Polla: el admin no ve la cuenta corriente)

- **`/polla/private/group_account`** (`polla/group-account/route/polla-group-account.route.ts`): todo el router queda para `POLLA_ACCOUNT_ROLES` (dueño, capitalista y superadmin). El admin ya no lee la cuenta de su grupo: `GET /`, `GET /previews` y `POST /liquidate` le dan 403. Se sacan `writableGroupId`/`assertInWritableGroup`, que solo filtraban para el admin.
- `current_account` y `expense` ya le daban 403 al admin; no cambian. El pasador sigue viendo solo su cuenta.
- Sin migración.

### Changed - 2026-10-29 (Polla: identificador opcional con jugador y ventas de la edición)

#### Migración `20261029064157_polla_identifier_rule_edition_sales.sql`
- **`polla_create_bet`**: el identificador ya no es obligatorio en todo lo que carga un pasador. Todo ticket tiene jugador o identificador: es obligatorio solo a nombre de un pasador (sin jugador), cargue quien cargue; a nombre de un jugador es opcional. Las repeticiones siguen copiando el del original.
- **`polla_daily_sales`** suma `p_edition_id`: sin fecha trae el total de la edición (todos los días de carga); con los dos, ese día en esa edición; sin ninguno, nada. Devuelve `group_number` y ordena por número de grupo.

#### Endpoints
- **`GET /polla/private/bet/sales`**: `polla_edition_id` (opcional) trae las ventas de toda la edición en vez de las del día (404 si no existe, 403 si es de otra organización). La respuesta suma `polla_edition_id` (`date` es `null` en ese caso) y cada grupo trae `group_number`. `PollaBetRepository.getDailySales` pasa a `getSales({ organizationId, date, editionId, cashierId, groupId })`.
- **`POLLA_BET_IDENTIFIER_REQUIRED`**: "Poné el identificador del ticket o cargalo a nombre de un jugador".

### Changed - 2026-10-27 (Polla: números por grupo, tickets nuevos, usuarios de calle, rol Super y liquidación por grupo)

#### Migración `20261027221618_polla_assistant_role.sql`
- **`polla_user_type_enum`** suma `ASSISTANT` (en pantalla, "Super"): asistente de carga de toda la organización. Va sola porque el valor nuevo de un enum no se puede usar en la misma transacción.

#### Migración `20261027221619_polla_group_numbers_street_users.sql`
- **`polla_groups.number`**: 1 a N dentro de la organización (backfill por orden de alta), `CHECK (number > 0)` e índice único `unique_polla_group_number_active`. El trigger `trg_assign_polla_group_number` le pone el siguiente libre al alta (también a la de `polla_create_group_with_admin`). El 0 es "sin grupo".
- **Números de usuario**: se reemplaza `unique_polla_user_number_active` (org + tipo) por `unique_polla_cashier_number_active` (pasador único dentro de su grupo; los sin grupo, entre ellos) y `unique_polla_player_number_active` (jugador único dentro de su pasador). Índice `idx_polla_users_org_number` para el buscador. Sin backfill: los datos cumplían una regla más estricta.
- **`polla_users.is_street`**: pasadores y jugadores de calle, sin usuario ni contraseña (`polla_users_street_check`). El login ya rechazaba `password_hash` NULL.
- **`ASSISTANT` en las reglas de usuarios**: `polla_users_role_fields_check` (sin comisión ni pasador) y `sync_polla_user_group` (sin grupo).
- **`polla_bets.identifier`**: identificador libre del ticket ("chicho", no único), hasta 60 letras (`polla_bets_identifier_length`).
- **`polla_load_cutoff`**: `ASSISTANT` tiene el corte del admin.
- **`polla_create_bet`** suma `p_identifier`:
  - Número de ticket `{grupo}-{YYYYMMDDHHmmssSSS}-{pasador}-{jugador}` (grupo 0 sin grupo; jugador 0 si es del propio pasador). Los tickets viejos no se tocan.
  - El identificador es obligatorio si carga un pasador o si la jugada es a nombre de un pasador (`POLLA_BET_IDENTIFIER_REQUIRED`); las repeticiones copian el del original, aunque sea NULL.
  - `ASSISTANT` carga a nombre de cualquier pasador o jugador de la organización, con la fecha de hoy y sin "sin cargo".
- **`polla_assert_bet_writable`**: `ASSISTANT` edita y borra en toda la organización hasta su corte.
- **`polla_repeat_bets`**: `ASSISTANT` repite en toda la organización; pasa el identificador del ticket original.

#### Endpoints
- **`POST /polla/private/bet`**: el pasador carga a nombre de sus jugadores (antes solo al suyo) y el Super, de cualquiera; recibe `identifier`.
- **`GET /polla/private/bet`**: `search` (nombre del jugador o identificador, dentro de la edición); `ticket_number` acepta el formato nuevo y se valida (va en un filtro `or=`). Los 17 dígitos sueltos traen el ticket en los dos formatos. Cada jugada trae `group_number` e `identifier`. El Super administra (`view=manage`) toda la organización con la versión pública y sus acciones.
- **`GET /polla/private/bet/sales`**: 403 para el Super.
- **`GET /polla/private/bet/check/:ticket`**: `holder.identifier` y `group_number` del pasador y de los ganadores.
- **`GET /polla/private/user/search`**: con `scope=writable` también el Super (toda la organización) y el pasador (solo sus jugadores). `q=2-5` busca el pasador 5 del grupo 2. Cada opción trae `group_number` e `is_street`.
- **`GET /polla/private/user/next-number`** (nuevo): siguiente número libre de un pasador en su grupo o de un jugador en su pasador, para precargar el alta.
- **`GET /polla/private/user/:id`**: también el Super (para el filtro de Administrar jugadas).
- **`POST/PUT /polla/private/user`**: `is_street`. De calle no lleva usuario ni contraseña; pasar a calle borra las credenciales y revoca las sesiones; pasar a aplicación pide usuario y contraseña. El número se controla en su ámbito (grupo o pasador), también al cambiar el pasador de un jugador. El blanqueo de contraseña da 400 para uno de calle.
- **`POST /polla/private/current_account/liquidate`**: exige `polla_group_id` (uuid o `none` para los sin grupo) y liquida solo ese grupo. La planilla sigue mostrando a todos.
- **Grupos** (`GET /polla/private/group`): ordenados por número.
- **`polla-errors.ts`**: mensajes para los índices y checks nuevos y `POLLA_BET_IDENTIFIER_REQUIRED`.

### Changed - 2026-10-26 (Polla: PDF de Jugadas)

- **`GET /polla/private/bet`** (`polla/bet/route/polla-bet.route.ts`): `export=true&view=public` (PDF de Jugadas) devuelve lo mismo que la lista de Jugadas: toda la organización en la versión pública, sin acciones y sin `manageScope`. Respeta `mine` y `load_from`/`load_to`.
  - El jugador sigue recibiendo 403 con `export=true`.
  - `export=true` sin `view` o con `view=manage` (PDF de Administrar jugadas) no cambia: sigue acotado a lo que administra cada rol.
  - Sin migración.

### Changed - 2026-10-23 (Polla: Jugadas de solo lectura y Administrar jugadas)

- **`GET /polla/private/bet`** (`polla/bet/route/polla-bet.route.ts`): nuevo parámetro `view`.
  - `view=public` (Jugadas): toda la organización en la versión pública (`toPublicBet`) para todos los roles, admin+ incluido, sin acciones (`can_edit`/`can_delete` en false). No consulta cortes de carga.
  - `view=manage` (Administrar jugadas): `manageScope` pisa los filtros de alcance. El pasador ve lo suyo y lo de sus jugadores (`cashierId`); el admin, su grupo (`groupId`), aunque pida otro; superadmin+, la organización. El jugador recibe 403. `with_free_repeats` solo se calcula acá.
  - `export=true` (PDF de tickets) usa el mismo alcance que `view=manage`.
  - Sin `view` (cuenta corriente) no cambia nada.
  - Sin migración.

### Changed - 2026-10-22 (Polla: grupos con admin, corte por rol, edición de pollas y repetir tickets)

#### Migración `20261021233442_polla_groups_with_admin.sql`
- **Un admin por grupo**: índice único parcial `unique_polla_group_admin_active`.
- **`sync_polla_user_group`** (trigger `trg_sync_polla_user_group`): el jugador toma el grupo de su pasador y solo cambia a otro pasador del mismo grupo (`POLLA_PARENT_OTHER_GROUP`). El grupo del pasador queda fijo desde el alta y el del admin solo se asigna si no tenía (`POLLA_USER_GROUP_LOCKED`). Owner, capitalista y superadmin no van en un grupo. Backfill del grupo de los jugadores existentes.
- **`polla_create_group_with_admin(org, nombre, admin JSONB)`**: crea grupo y admin en una sola transacción, como `polla_create_organization_with_capitalist`.

#### Migración `20261021233443_polla_group_accounts.sql`
- **Tabla `polla_group_accounts`**: una fila por grupo y fecha de liquidación. Guarda lo que dejaron los pasadores (suma de `subtotal` de las filas del grupo), los gastos del grupo, el arrastre, el % y la comisión del admin, el saldo, los ajustes, lo pagado y el total (lo que la organización le debe al admin).
- **`polla_group_pending_cashiers(grupo, fecha)`**: pasadores del grupo con movimientos sin liquidar hasta la fecha (filas calculadas o jugadas que todavía no se calcularon).
- **`polla_group_account_preview(org, grupo, fecha)`**: período desde el día siguiente a la última liquidación del grupo, base = deja de los pasadores − gastos del grupo + arrastre anterior, y pasadores pendientes.
- **`polla_liquidate_group(...)`**: con base positiva la comisión es `base × %` y el arrastre vuelve a 0; si no, no hay comisión y se arrastra. Falla con pasadores pendientes (`POLLA_GROUP_CASHIERS_PENDING`) o si hay una liquidación posterior (`POLLA_GROUP_ACCOUNT_LATER_EXISTS`). Una liquidación de la misma fecha se rehace.
- **`polla_delete_group(grupo, actor)`**: borra el grupo con su admin, pasadores y jugadores y les revoca las sesiones. Lo rechaza con jugadas en ediciones activas (`POLLA_GROUP_HAS_ACTIVE_BETS`), pasadores sin liquidar o un período del grupo sin liquidar (`POLLA_GROUP_ACCOUNT_OPEN`).

#### Migración `20261021233444_polla_cutoffs_editions_repeat.sql`
- **Columnas**: `polla_editions.surprise_pool_amount` (pozo sorpresa), `polla_bets.is_free` (repetida sin cargo) y `polla_bets.repeated_from_bet_id`, con sus índices.
- **Cierre de carga hasta el primer sorteo**: se saca el CHECK `load_limit_date < start_date`. El trigger `validate_polla_edition_load_limit` exige `cierre < inicio + hora del turno`, así que una polla de un día puede cerrar la carga el mismo día (`POLLA_LOAD_LIMIT_AFTER_FIRST_DRAW`).
- **`polla_load_cutoff(edición, rol)`**: única fuente de la regla de corte.
  - Pasador y jugador: fecha y hora de cierre de la edición.
  - Admin: el día de cierre a la hora del turno activo más tarde de la organización (nunca antes que el cierre del pasador) y nunca después del primer sorteo.
  - Superadmin+: sin corte, hasta `end_date`.
- **`polla_can_load`, `polla_loadable_editions`, `polla_editions_load_state`**: se arman sobre `polla_load_cutoff`. `polla_now()` da la hora de Argentina.
- **`polla_create_bet`**:
  - El rol sale del actor; `p_force` queda sin uso para la API del deploy.
  - A nombre de quién carga cada rol: el admin, en su grupo (`POLLA_USER_OTHER_GROUP`); el pasador, a él o a sus jugadores; el jugador, a él (`POLLA_BET_TARGET_FORBIDDEN`).
  - `p_date` solo cuenta para superadmin+.
  - Nuevos `p_free` (amount 0, solo admin+) y `p_repeated_from`.
- **`polla_update_bet_numbers` / `polla_delete_bet`**: el permiso sale de `polla_assert_bet_writable`. Superadmin+ siempre; el admin, en su grupo hasta su corte; el pasador solo borra lo suyo hasta el cierre de carga. El pasador no edita (`POLLA_BET_WRITE_FORBIDDEN`).
- **`polla_repeat_bets(actor, edición, ids, free)`**:
  - Repite tickets a nombre de su dueño original (un jugador, con su pasador actual).
  - Los que no puede repetir vuelven en `skipped` con el motivo (`POLLA_BET_OUT_OF_SCOPE`, `POLLA_SOURCE_EDITION_NOT_FINISHED`, etc.).
  - Sin cargo exige edición fuente `FINISHED` y actor admin+, sin límite de veces.
- **`polla_update_edition(edición, cambios)`**:
  - El precio vale para las jugadas nuevas: cada jugada guarda el suyo.
  - Con ganador solo se renombra (`POLLA_EDITION_HAS_WINNERS_LOCKED`).
  - Con sorteos cargados no cambian quiniela, turno ni inicio (`POLLA_EDITION_DRAWS_LOCKED`), y el fin no puede quedar antes del último sorteo (`POLLA_EDITION_END_BEFORE_DRAW`).
  - Extender una edición `FINISHED` sin ganador la vuelve a `ACTIVE`, salvo que ya se hayan repetido tickets sin cargo desde ella (`POLLA_EDITION_EXTEND_AFTER_FREE_REPEAT`). El solape sigue bloqueado por `no_overlapping_polla_editions`.
- **`polla_process_edition_hits`**: premio = `(pozo + pozo sorpresa) / ganadores`.
- **`polla_daily_sales`**: nuevo `p_group_id` y deja afuera las jugadas sin cargo.

#### Endpoints
- **Grupos (`/group`, nuevo `group/route/polla-group.route.ts`)**:
  - Los arman superadmin, capitalista y dueño. `POST` crea grupo + admin.
  - `POST /:id/admin` asigna a un grupo sin admin uno del modelo anterior o uno nuevo; `GET /admins-without-group` los lista.
  - `DELETE` llama a `polla_delete_group`.
  - El listado trae el admin de cada grupo (solo para superadmin+).
- **Cuenta del grupo (`/group_account`, nuevo)**:
  - `GET /` lista las liquidaciones; el admin ve solo las de su grupo.
  - `GET /previews?date=` muestra lo que se liquidaría a cada grupo, con pasadores pendientes y `liquidated_on_date`.
  - `POST /liquidate` es solo para superadmin+.
- **Middleware**: un ADMIN sin grupo (modelo anterior) recibe 403 en todo menos validar sesión, cambiar contraseña y salir.
- **Usuarios**:
  - El admin lista, crea y edita solo pasadores y jugadores de su grupo. Su pasador queda en su grupo y el jugador cuelga de un pasador del grupo.
  - El grupo no se edita en `PUT /user/:id`.
  - `GET /user/search` lo usan todos para filtrar jugadas. Con `scope=writable` (para cargar a nombre de otro) es solo admin+, y el admin solo busca en su grupo. Acepta `polla_group_id` y `parent_polla_user_id`.
  - `GET /user/by-number` del admin busca solo en su grupo.
- **Jugadas**:
  - Todos ven las jugadas de la organización y filtran por grupo, pasador, jugador, `winner=true|false` y `hits=10,9,8,7`.
  - Cada jugada trae `can_edit` y `can_delete`, calculados con el corte del rol.
  - Nuevos `POST /bet/repeat` (pago), `POST /bet/free-repeat` (admin+) y `GET /bet/mine/last-edition`.
  - `GET /bet/ticket/:n` busca en el alcance del rol y trae el dueño.
  - `with_free_repeats=true` agrega las veces que se repitió sin cargo cada ticket.
  - Ventas: el admin ve solo su grupo.
- **Ediciones**:
  - Crear, editar y borrar es solo para superadmin+.
  - `PUT` usa `polla_update_edition`: se saca el bloqueo del precio con jugadas cargadas y se suma `surprise_pool_amount`.
  - `loadable=true` usa `polla_loadable_editions` y trae `my_load_cutoff`.
  - Los totales (recaudado y cantidad) son solo para superadmin+.
- **Quinielas, turnos y resultados**: escritura solo para superadmin+; el admin lee.
- **`polla-errors.ts`**: mensajes para los códigos nuevos. Si varios matchean, gana el más largo (`POLLA_EDITION_HAS_WINNERS` es prefijo de `..._LOCKED`).

### Changed - 2026-10-21 (Polla: usuarios ordenados por número)

- **`polla-user.repository.ts` → `getAll`** (`GET /user`): sigue agrupado por tipo, pero dentro de cada tipo ordena por `number` de menor a mayor (los que no tienen número al final) y después por nombre. Antes ordenaba por nombre, así que pasadores y jugadores no salían en orden de número.

### Changed - 2026-10-20 (Polla: el admin no ve la cuenta corriente; capitalistas fuera de Usuarios)

- **`polla-current-account.route.ts`**: la cuenta corriente la ven y liquidan solo dueño, capitalista y superadmin (`POLLA_ACCOUNT_ROLES`). El pasador sigue viendo la suya. El ADMIN recibe 403 en `GET /current_account`, `/totals` y `/:id`, y en `calculate`, `liquidate`, `bulk` y `PUT /:id`. Antes podía ver todo y liquidar. El jugador queda afuera por el guard (se borran los chequeos sueltos).
- **`polla-expense.route.ts`**: los gastos (ticket de cobros y pagos) son parte de la cuenta corriente y quedan para `POLLA_ACCOUNT_ROLES`. Antes también entraba el ADMIN.
- **`polla-user.route.ts`**: `GET /user` ya no lista capitalistas, ni pidiéndolos con `user_type=CAPITALIST`: se ven y se administran desde Organizaciones (`pollaUserListTypes`). Crearlos ya estaba bloqueado (`POLLA_CREATABLE_TYPES`).

### Changed - 2026-10-20 (Polla: jugadas borradas en el pase, liquidación por rango y carga de ADMIN+)

#### Migración `20261020212216_polla_deleted_bets_range_admin_load.sql`
- **`polla_bets.deducted_on`** (DATE): día en que la baja de una jugada se descuenta del pase de su pasador. Lo pone solo `polla_delete_bet`. Las bajas anteriores y las jugadas que anula el borrado de una edición quedan en NULL y siguen fuera de la cuenta corriente, como hasta ahora (no se reescribe lo liquidado). Índices parciales `idx_polla_bets_org_deducted_on` e `idx_polla_bets_cashier_deducted_on`.
- **`polla_current_accounts.bets_pass` y `deleted_pass`**: "Pase jugadas" (todo lo cargado ese día, incluidas las que se borraron después) y "Borradas" (lo que se descuenta ese día). `pass` = `bets_pass − deleted_pass + reclamos positivos` y la comisión se calcula sobre ese pase. El día de una baja el pase y la comisión pueden quedar negativos: se revierte lo que ya se liquidó. Backfill: `bets_pass = pass − GREATEST(claims, 0)`.
- **`polla_delete_bet`**: ya no tira `POLLA_BET_DELETE_LIQUIDATED`. El pasador borra lo suyo y lo de sus jugadores hasta el cierre de carga aunque su cuenta ya se haya liquidado: la jugada sigue en el pase de su día de carga (lo liquidado no cambia) y se descuenta hoy, o mañana si su cuenta ya se liquidó hoy. Recalcula la fila del día del descuento y devuelve `deducted_on`. Todas las bajas pasan por la cuenta corriente, también las del mismo período.
- **`polla_calculate_current_account`** y **`polla_update_current_account_recompute`**: arman `bets_pass` y `deleted_pass` con la regla de arriba. Ahora tienen `REVOKE`/`GRANT` a `service_role` como el resto.
- **`polla_recalculate_open_period`**: los días con bajas (`deducted_on`) también se recalculan.
- **`polla_current_account_period_rows`**: nuevo `p_from DATE DEFAULT NULL`. Con `p_from` el período es `[p_from, p_date]` (liquidación por rango); sin él, cada pasador sigue arrancando el día siguiente a su última liquidación. `period` suma también `bets_pass` y `deleted_pass`. El saldo anterior es el del primer día, así que `saldo anterior + subtotal − cobros + pagos = total`.
- **`polla_current_account_daily_totals`**: agrega `total_bets_pass` y `total_deleted_pass`.
- **`polla_create_bet`**: con `p_force` (ADMIN y superiores) no hay cierre de carga: cargan mientras la edición esté `ACTIVE` y hasta su último día de juego (`polla_today() > end_date` → `POLLA_LOAD_LIMIT_EXCEEDED`). Con la polla en juego, los aciertos de los sorteos ya procesados no se suman solos: hay que volver a generar los ganadores de esos días. Pasador y jugador siguen con fecha y hora de cierre.

#### Endpoints
- **`GET /bet`**:
  - `with_deducted=true`: suma a las activas las borradas que siguen en el pase de jugadas de su día (los tickets del período cuadran con "Pase jugadas").
  - `deducted_from` / `deducted_to`: solo las borradas que se descuentan en ese rango (cuenta como filtro que acota el listado).
  - Los dos son de la liquidación: el jugador recibe 403 y el pasador ve solo lo imputado a él.
  - `IPollaBetPublic` trae `deducted_on`.
- **`DELETE /bet/:id`**: devuelve `deducted_on`. `can_delete` del pasador ya no mira la liquidación (sí que la jugada no esté borrada).
- **`GET /current_account?date=&range_from=`** y **`POST /current_account/calculate|liquidate`** con `range_from`: montos del rango `[range_from, date]` (hasta 62 días, `range_from <= date`, si no 400). Liquidar sigue marcando `date`, que es el Hasta.
- **`GET /edition?loadable=true`**: para ADMIN y superiores filtra `end_date >= hoy` (`adminLoadableOn`) en lugar de `load_limit_date`.

#### Otros
- `PollaCurrentAccountRepository.getLastLiquidatedDate` se borra: quedó sin uso. `POLLA_BET_DELETE_LIQUIDATED` se deja en `polla-errors.ts` para la RPC anterior durante el deploy.

### Added - 2026-10-15 (Polla: filtro de ediciones por período)

- **`GET /edition?periods=`**: lista separada por coma de `UPCOMING`, `PLAYING` y `FINISHED` (`POLLA_EDITION_PERIOD`). Lo usan los checkboxes "Futuras / Jugando / Pasadas" de la pantalla de ediciones; se filtra en la base para que el scroll infinito pagine bien.
  - `UPCOMING`: `ACTIVE` con `start_date` posterior a hoy.
  - `PLAYING`: `ACTIVE` con `start_date` hasta hoy. Sigue acá pasado `end_date` hasta que se procesa el resultado y queda `FINISHED`.
  - `FINISHED`: cerradas, con ganador o sin ganador.
  - "Hoy" es `pollaToday()` (Argentina, del servidor). Los valores se validan contra el enum (otro valor → 400 "Período inválido"), así que en el `or` de PostgREST no entra texto del cliente.
  - Sin `periods`, o con los tres, no filtra.
- **`PollaEditionRepository.getAll`**: filtro `periods` (`{ list, today }`), con un único `or` y una condición por período.

### Changed - 2026-10-14 (Polla: los admin cargan hasta el final del día de cierre)

- **Migración `20261014225307_polla_admin_load_until_end_of_day.sql`**: `polla_create_bet` con `p_force` (ADMIN y superiores) ya no saltea el cierre. Carga hasta el final del día `load_limit_date` (`polla_today() > load_limit_date` → `POLLA_LOAD_LIMIT_EXCEEDED`), sin mirar `load_limit_time`.
  - Ejemplo: si la edición cierra el viernes 16/10 a las 12:00, pasadores y jugadores cargan hasta esa hora y los admin hasta el viernes a las 23:59:59 (hora de Argentina). Antes los admin podían cargar en cualquier momento.
  - `p_force` conserva el nombre para que la API anterior siga funcionando durante el deploy.
  - Editar y borrar jugadas no cambia: con force, el admin sigue pudiendo pasado el cierre.
- **`GET /edition?loadable=true`**: para ADMIN y superiores filtra solo por fecha (`load_limit_date >= hoy`). Para pasador y jugador sigue mirando fecha y hora.
- **`polla-errors.ts`**: `POLLA_LOAD_LIMIT_EXCEEDED` dice "Cerró la carga de esta edición", sin "(fecha y hora de cierre)", porque para los admin el cierre es solo la fecha.

### Changed - 2026-10-14 (Polla: buscador de usuarios por número)

- **`GET /user/search`**: ordena por número (`number` ascendente, sin número al final). Si un pasador y un jugador comparten número, el pasador va primero.
  - Antes salían todos los pasadores y después los jugadores. El desplegable de la web se lee como una lista por número.
- **`GET /user?search=`** (listado de Usuarios): solo dígitos busca el número exacto. Otro texto sigue buscando con `ilike` en nombre, apellido y usuario.
- **`helper/search.ts`**: `searchNumber` decide cuándo lo escrito es un número. Lo usan `PollaUserRepository.getAll` y `search`.

### Changed - 2026-10-13 (Polla: número por tipo y buscador de pasadores)

#### Número de usuario único por tipo
- **Migración `20261013221747_polla_user_number_per_type.sql`**: `unique_polla_user_number_active` pasa a ser `(polla_organization_id, user_type, number)`.
  - Un pasador y un jugador pueden compartir número; dos jugadores (o dos pasadores) de la misma organización, no.
  - El índice conserva el nombre, así que `polla-errors.ts` lo sigue traduciendo. El mensaje de respaldo ahora dice "para ese tipo de usuario".
  - No necesita backfill: los números ya eran únicos por organización.
- **`polla-user.route.ts`**: alta y edición chequean el número antes de guardar (`PollaUserRepository.isNumberTaken`). Si está ocupado devuelven 409 "Ese número de jugador ya está en uso" (o "de pasador").
- **`GET /user/by-number/:number`**: si el número lo comparten un pasador y un jugador devuelve 409 "buscalo por nombre", en vez de un 500. La web nueva usa el buscador; queda para la web vieja durante el deploy.

#### Buscador de pasadores y jugadores
- **`GET /user/search`** (ADMIN y superiores): `q` y `user_type` (separados por coma, solo `CASHIER`/`PLAYER`), paginado.
  - Solo dígitos busca el número exacto; otro texto busca con `ilike` en nombre, apellido y usuario; vacío trae todos.
  - Orden: pasadores primero, después por número.
  - Cada fila trae `cashier_name`/`cashier_number`: el pasador del jugador, o el propio pasador.
- **`PollaUserRepository.search`**: embebe al pasador por columna (`parent:parent_polla_user_id(...)`). Con `polla_users!parent_polla_user_id` PostgREST trae los jugadores del pasador.
- **`helper/search.ts`** (nuevo): `ilikeTerm`/`ilikeAny` arman el patrón entre comillas dobles, así `,`, `(` o `)` escritos por el usuario no rompen el `.or()`.
  - El `search` de `GET /user` lo usa también: deja de interpolar el texto crudo y suma el apellido.

### Changed - 2026-10-12 (Polla: cuarta tanda del cliente)

#### Borrado de jugadas por el pasador
- **Migración `20261012210905_polla_cashier_delete_until_load_limit.sql`**: `polla_delete_bet` sin force deja de exigir que la jugada sea del día.
  - El pasador borra lo suyo y lo de sus jugadores mientras la carga de la edición siga abierta (fecha y hora de cierre). Con la polla en juego la carga ya cerró.
  - Si su cuenta ya se liquidó el día de carga o después, devuelve `POLLA_BET_DELETE_LIQUIDATED` y solo un admin puede borrarla.
- **`polla-errors.ts`**: error nuevo `POLLA_BET_DELETE_LIQUIDATED` (403).
- **`polla-bet.route.ts`**: `can_delete` del pasador sigue la misma regla.
  - Usa el cierre de carga de cada edición, con el nuevo `PollaEditionRepository.getLoadLimits` y `isPollaLoadOpen` en `helper/date.ts`.
  - Usa la última liquidación del pasador, con el nuevo `PollaCurrentAccountRepository.getLastLiquidatedDate`.

#### Cuenta corriente por período (liquidación semanal)
- **Migración `20261012210906_polla_current_account_period.sql`**: las filas diarias no cambian. Se suman dos funciones:
  - **`polla_current_account_period_rows`**: devuelve las filas de un día. Cada una trae en `period` lo acumulado desde el día siguiente a la última liquidación del pasador:
    - pase, aciertos, reclamos, comisión, deja, subtotal, cobros y pagos;
    - saldo anterior al inicio del período;
    - total a la fecha.
  - **`polla_recalculate_open_period`**: recalcula todos los días con movimiento del período abierto más viejo de la organización, hasta 62 días hacia atrás. Después vuelve a encadenar los saldos. Así entran los días que nunca se calcularon.
  - Índice parcial `idx_polla_current_accounts_liquidated`.
- **`polla-current-account.route.ts`**:
  - `GET /current_account?date=` devuelve las filas con `period`. Con `from`/`to` no cambia.
  - `POST /calculate` recalcula el período abierto.
  - `POST /liquidate` recalcula y marca el día como liquidado para todos, lo que cierra sus períodos.
  - `PUT /:id` con `liquidate` recalcula el período antes de liquidar.
- **`PollaCurrentAccountRepository`**: `getPeriodRows`, `recalculateOpenPeriod`, `markDayLiquidated` y `getLastLiquidatedDate`. Sale `calculate`, que quedó sin uso.
- **`GET /bet`**: filtros nuevos `load_from`/`load_to` y `hit_from`/`hit_to`, de hasta 62 días. Son los tickets y ganadoras del período que se liquida.

#### PDF de tickets
- **`GET /bet?export=true`**: páginas de hasta 1000 jugadas (`POLLA_EXPORT_PAGE_SIZE`) con el keyset que ya existía.
  - Exige una edición.
  - El jugador recibe 403, porque no imprime.
- **`helper/pagination.ts`**: `parsePagination(query, maxLimit)`.

### Changed - 2026-10-12 (Polla: tercera tanda del cliente)

#### Alcance por organización
- **`helper/scope.ts`**: todos los roles, OWNER incluido, operan solo sobre su organización. Pedir otra devuelve 403, y `resolveOptionalOrganizationId` ya no devuelve "todas" para el OWNER.
- Se sacan las excepciones del OWNER en jugadas, catálogos, cuenta corriente, ediciones, resultados y usuarios. El OWNER sigue administrando las organizaciones (y el capitalista de cada una) desde `/organization`.

#### Usuarios y contraseñas
- **`polla-user.route.ts`**:
  - El alta usa `canCreatePollaUser`. Superadmin, capitalista y OWNER crean jugadores eligiendo el pasador; el trigger valida que sea un pasador activo de la organización.
  - El blanqueo exige `canResetPollaPassword(actor, objetivo)` y rechaza blanquearse a uno mismo:
    - el OWNER blanquea capitalistas (vía Organizaciones) y a todos los de su organización;
    - el capitalista, a los de su organización;
    - el superadmin, a admin y pasador;
    - el admin, a pasadores;
    - el pasador, a sus jugadores.
  - `GET /user/by-number/:number` es solo ADMIN+ y busca pasadores y jugadores.
- **`polla-auth.repository.ts`**: el blanqueo deja la contraseña definitiva (`password_reset_required = false`). Sigue destrabando la cuenta y cerrando las sesiones.
- **`POST /auth/change-password`**: solo responde mientras `password_reset_required`, que hoy solo puede tener el OWNER del seed con la contraseña inicial publicada en el repositorio. El resto recibe 403.
- **Migración `20261012012417_polla_definitive_passwords.sql`**: las contraseñas temporales pendientes pasan a definitivas, salvo la del OWNER del seed si sigue con la contraseña inicial.

#### Grupos
- **`polla-catalog.route.ts`**: los grupos los crean, renombran y borran solo OWNER y capitalista. La lectura sigue abierta a todos.

#### Jugadas
- **`polla-bet.route.ts`**:
  - Editar es solo ADMIN+. Eliminar: ADMIN+, o el pasador sobre lo suyo o lo de sus jugadores. El jugador recibe 403 en las dos.
  - `can_edit` sale de la vista pública y `can_delete` es solo para el pasador.
  - Pasador y jugador cargan únicamente a su nombre (se saca la carga del pasador a nombre de sus jugadores).
  - `date` solo se toma de un ADMIN+: antes un pasador o un jugador podía mandar una fecha anterior y saltear el cierre de carga.
  - `GET /bet/check/:ticketNumber` (staff, solo la propia organización): devuelve `IPollaTicketCheck`, con la jugada, el titular (pasador, o jugador y su pasador), la edición con su pozo y los ganadores con su premio.
- **`polla-bet.repository.ts`**: `getForCheck`, y un helper `ticketPattern` (ticket completo o prefijo de 17 dígitos) que comparte con `getByTicketNumber`.

#### Hora de cierre de carga
- **Migración `20261012012416_polla_edition_load_limit_time.sql`**:
  - columna `polla_editions.load_limit_time TIME NOT NULL DEFAULT '23:59:59'` (las ediciones existentes conservan el cierre a fin de día);
  - función `polla_load_closed(date, time)` con la hora de Argentina;
  - `polla_create_bet`, `polla_update_bet_numbers` y `polla_delete_bet` controlan el cierre por fecha y hora (sin `p_force`).
- **`polla-edition.route.ts`/`repository`**: filtro `loadable=true` (carga abierta ahora, con fecha y hora del servidor). `loadable_on` sigue aceptándose.
- **`helper/date.ts`**: `pollaNowTime()`.
- **`polla-errors.ts`**: `POLLA_LOAD_LIMIT_EXCEEDED` → "Cerró la carga de esta edición (fecha y hora de cierre)".

### Changed - 2026-10-06 (Polla: resultados de 2 cifras)

- **Migración `20261006140000_polla_results_two_digits.sql`**:
  - Los resultados se cargan con 2 cifras (00 a 99) y se comparan tal cual con los números jugados. Antes se cargaban 4 cifras y el procesamiento se quedaba con las 2 últimas.
  - Los resultados ya cargados se pasan a sus 2 últimas cifras, que es lo mismo que usaba el procesamiento: no cambia ningún acierto.
  - Trigger `validate_polla_result_numbers`: cada resultado tiene que tener 2 cifras (`POLLA_RESULTS_INVALID`).
  - `polla_process_edition_hits` compara cada resultado sin `RIGHT()`.
- **`polla-result.route.ts`**: se saca el recorte a 2 cifras para pasador y jugador, porque todos los resultados ya tienen 2 cifras.

### Fixed - 2026-10-06 (Polla: pase inflado por ediciones borradas)

- **Causa del pase de $20.000 con 4 jugadas (develop):** borrar una edición solo le ponía `deleted_at` a la edición. Sus jugadas seguían vivas y `polla_calculate_current_account`, que suma por pasador y día, las contaba en el pase. Walter tenía el 05-10 un pase de $22.000: 1 jugada de la edición vigente y 10 de dos ediciones de prueba borradas.
- **Migración `20261006130000_polla_delete_edition_voids_bets.sql`**:
  - `polla_delete_edition(edition, actor)`: borra la edición, anula sus jugadas y recalcula la cuenta corriente de cada pasador y día afectado (`polla_refresh_current_account_row`). No borra una edición con ganadores (`POLLA_EDITION_HAS_WINNERS`).
  - Arreglo de datos: anula las jugadas que quedaron vivas en ediciones ya borradas (con la fecha de borrado de su edición) y recalcula sus cuentas. En develop, Walter pasa de $22.000 a $2.000 y Pasador Prueba de $6.000 a $2.000 el 05-10.
- **`polla-edition.route.ts`**: `DELETE /edition/:id` usa la RPC y devuelve `voided_bets`.

### Changed - 2026-10-06 (Polla: segunda tanda del cliente)

#### Jugadas sin créditos, fechas de Argentina y cuenta corriente al día
Cada pasador cobra las jugadas por fuera de la aplicación, así que dejan de existir los créditos.
- **Migración `20261006120000_polla_bets_without_credits.sql`**:
  - `polla_today()`: fecha de negocio en Argentina. El servidor y la base corren en UTC, y una jugada cargada después de las 21 caía en el día siguiente.
  - `polla_create_bet` ya no debita créditos. El número de ticket usa la hora de Argentina (igual que QuiniApp) y el día por defecto es `polla_today()`. Guarda quién cargó la jugada en la columna nueva `polla_bets.created_by`.
  - `polla_delete_bet` ya no devuelve créditos. Sin `force` (pasador o jugador) solo borra jugadas cargadas hoy (`POLLA_BET_DELETE_ONLY_SAME_DAY`): borrar una de un día anterior cambiaría una liquidación ya hecha.
  - `polla_update_bet_numbers` controla el límite de carga con `polla_today()`.
  - `polla_refresh_current_account_row(cashier, date, org)`: si la cuenta corriente del día ya estaba calculada, alta y baja de jugadas la recalculan para ese pasador y arrastran el saldo. Antes el pase quedaba con las jugadas que había al calcular (por ejemplo, $20.000 de pase con 4 jugadas de $2.000 después de borrar otras).
  - `REVOKE`/`GRANT` a `service_role` en todas las funciones recreadas.
- **Migración `20261006120100_polla_player_numbers.sql`**: pasadores y jugadores necesitan número (`CHECK polla_users_number_required`), porque se los busca por número para cargarles jugadas. A los que ya existían sin número se les asignan los siguientes libres de su organización.
- **Migración `20261006120200_polla_sales_and_current_account_reports.sql`**:
  - Índice `idx_polla_bets_org_load_date`.
  - `polla_daily_sales(org, date, cashier?)`: boletas y monto del día por grupo.
  - Tabla `polla_org_expenses`: gastos de la organización o de un grupo por día. Es la de `org_expenses` de QuiniApp.
  - `polla_current_account_daily_totals(org, from, to, group?, user?)`: totales por día de la cuenta corriente, con gastos y `net_balance` (cobros − pagos − gastos).
- **Migración `20261006120300_polla_organization_with_capitalist.sql`**: `polla_create_organization_with_capitalist` crea la organización y su capitalista en una sola transacción. Si el usuario está repetido, no queda la organización.
- **Errores**: `POLLA_BET_DELETE_ONLY_SAME_DAY` y `polla_users_number_required`. Se sacan los de créditos.
- **`helper/date.ts`**: `pollaToday()`, la fecha de Argentina para Node. `polla-bet.repository.create` la usa por defecto en vez de la fecha UTC.

#### Usuarios
- **`polla-user.route.ts`**:
  - Solo un pasador crea jugadores: cualquier otro rol recibe 403 "Solo un pasador puede crear jugadores".
  - `POST /user/:id/reset-password`: blanqueo con contraseña temporal. Obliga a cambiarla al entrar, levanta el bloqueo y cierra las sesiones (`PollaAuthRepository.resetPassword`).
  - `GET /user/by-number/:number`: pasador o jugador por número para cargarle una jugada. ADMIN+ busca en su organización y el pasador entre sus jugadores.
  - `PUT /:id` no cambia la contraseña (se usa el blanqueo). El pasador no puede cambiar la comisión ni el pasador de un jugador.
  - Se sacan `/me/credits` y `/:id/credits`, y los métodos de créditos del repositorio.
- **Sesión**: `credit_balance` sale de `/auth/validate`, login y refresh.

#### Jugadas
- **`polla-bet.route.ts`**:
  - Carga a nombre de otro: ADMIN+ para cualquier pasador o jugador de la organización, y el pasador para sus jugadores.
  - Borrado: el pasador también puede borrar las jugadas imputadas a él (las de sus jugadores), siempre que sean del día. La proyección pública suma `can_delete` y `amount` (este último solo en las propias).
  - `GET /bet/last`: la última jugada que cargó el propio usuario, para "Repetir última jugada".
  - `GET /bet/sales?date=`: ventas del día. ADMIN+ recibe el total y el desglose por grupo; el pasador, solo lo suyo; el jugador recibe 403.
  - Filtros `load_date` y `hit_date` para todos los roles. Con alguno de los dos ya no hace falta elegir edición (para la liquidación).
- **`polla-edition.route.ts`**: no deja cambiar `ticket_price` si la edición ya tiene jugadas. Las jugadas guardan el precio con el que se cargaron, y cambiarlo desfasa el pase.

#### Resultados
- **`polla-result.route.ts`**: pasador y jugador reciben los resultados con las 2 últimas cifras. ADMIN+ recibe las 4.

#### Organizaciones
- **`organization/route/polla-organization.route.ts`** (nuevo; reemplaza al router genérico de catálogos para organizaciones):
  - `GET` devuelve cada organización con su capitalista.
  - `POST` crea la organización con su capitalista.
  - `PUT` cambia el nombre y `DELETE` la borra.
  - `POST /:id/capitalist/reset-password` blanquea la contraseña del capitalista.
  - Todas las escrituras son solo del OWNER.

#### Cuenta corriente y gastos
- **`polla-current-account.route.ts`**:
  - Filtro `user_number`.
  - `GET /totals?from&to&polla_group_id` (el pasador recibe solo los suyos).
  - `PUT /:id` acepta `liquidate: true` para marcar la fila como liquidada.
- **`expense/route/polla-expense.route.ts`** (nuevo, ADMIN+): `GET ?date&polla_group_id`, `POST` y `DELETE /:id` de gastos, montado en `/expense`.

### Changed - 2026-10-05 (Polla: ajustes del cliente)

#### Números repetidos y aciertos por casillero con fecha
Una jugada puede repetir números (el 32 cinco veces) y cada aparición necesita su propia salida a lo largo de la edición: las 5 en un mismo sorteo o repartidas entre varios días. Antes los números tenían que ser distintos y los aciertos se guardaban sin fecha, así que no había forma de corregir un sorteo mal cargado.
- **Migración `20261005120000_polla_repeated_numbers_hit_dates.sql`**:
  - El trigger `validate_polla_bet_numbers_distinct` se reemplaza por `validate_polla_bet_numbers`, que solo valida el formato `^\d{2}$`.
  - Columna nueva `polla_bets.hit_dates DATE[]`, en paralelo a `numbers`: día en que acertó cada casillero, o NULL. `hits` y `hit_numbers` pasan a ser derivados (`hit_numbers` ahora incluye repetidos). El backfill le pone a cada casillero ya acertado el primer sorteo de la edición en que salió su número. No cambia ningún `hits`, `winner`, `prize` ni estado de edición.
  - `polla_process_edition_hits` reescrita. Reprocesar el día D libera solo los casilleros marcados con D y los reasigna con los resultados actuales de D, contando repeticiones dentro del sorteo. Si el resultado se borró, D queda sin aciertos. Las marcas de otros días no se tocan. Los ganadores se derivan de las marcas: una jugada se completa el día de su último acierto y gana quien se completó primero. Así, corregir un resultado que había generado un ganador lo revierte y reabre la edición. También procesa ediciones `FINISHED` cuyo ganador es de D o posterior. Devuelve además `winner_date`, `previous_winner_date` y `reopened`.
  - `polla_process_results_and_accounts` recorre las ediciones del turno que cubren el día, no los resultados cargados, así un resultado borrado también limpia sus aciertos. Recalcula la cuenta corriente de D y de los días ganadores viejo y nuevo, y arrastra el saldo con `polla_cascade_current_account_from_date`.
  - `polla_update_bet_numbers` también limpia `hit_dates`.
  - Índices: se crea `idx_polla_bets_edition_ranking (polla_edition_id, hits DESC, created_at DESC, polla_bet_id DESC)` para el ranking con keyset. Se dropean `idx_polla_bets_edition_hits` (cubierto) e `idx_polla_bets_edition_pending` (el procesamiento ya no filtra por `winner = FALSE`).
- **`polla-errors.ts`**: se quita `POLLA_NUMBERS_NOT_DISTINCT`.

#### Liquidación sin deje
- **Migración `20261005120100_polla_settlement_without_leave.sql`**: `fee_plus = 0` para todos los pasadores. Con eso las funciones existentes dejan `drag` y `leave` en 0; el historial no se toca.
- **`polla-user.route.ts`**: el alta de un pasador guarda `fee_plus = 0` y la edición ignora `fee_plus`.
- **`polla-current-account.route.ts`**: `calculate`, `liquidate` y la edición por fila calculan siempre con `calculateLeave = false` y `leaveInSubtotal = false`. Los parámetros `leave` y `leave_in_subtotal` se ignoran.

#### Privilegios por rol (como QuiniApp)
- **`polla-bet.route.ts`**:
  - Pasadores y jugadores reciben de cada jugada una proyección pública (`toPublicBet`): grupo, pasador, cliente, números, `hit_dates`, aciertos, estado, más `is_mine` y `can_edit`. No reciben ids internos ni montos; el premio solo viene si la jugada ganó. Admin+ recibe la fila completa.
  - El jugador ya no ve las jugadas anónimas: ve el nombre del jugador y del pasador. Si la jugada es del pasador, `client_name` va en `null`.
  - `mine=true`: el pasador ve las imputadas a él (las suyas y las de sus jugadores) y el jugador, las propias. La búsqueda por `ticket_number` queda habilitada para todos.
  - `sort=hits|recent`, por defecto `hits` (ranking), con cursor keyset de tres niveles (`hits|created_at|id`) validado igual que el de dos.
  - `GET /ganadores` usa la misma proyección.
- **`polla-bet.repository.ts`**: el grupo viaja embebido (`polla_groups(name)`) y cada fila suma `group_name` y `client_name`.
- **`polla-edition.route.ts`**: `bets_count` y `collected_amount` (totales) solo se le mandan a admin+.

#### Repetir ticket
- **`GET /api/polla/private/bet/ticket/:ticketNumber`**: devuelve `{ ticket_number, polla_edition_id, numbers }`. Acepta el número completo, o los 17 dígitos sin `-<pasador>` (búsqueda por prefijo, como QuiniApp). Admin+ busca en la organización, el pasador en lo imputado a él y el jugador en lo propio.

#### Tema por usuario
- **Migración `20261005120200_polla_user_theme.sql`**: `polla_users.theme` (`'light' | 'dark'`, por defecto `'light'`).
- **`PUT /api/polla/private/auth/preferences`** (cualquier rol): guarda el tema y devuelve el usuario de sesión. `theme` se suma a `/auth/validate`, login y refresh.

### Fixed - 2026-10-04 (Borrado de archivo y tamaño de base)

#### "Borrar datos" fallaba por statement timeout
`cleanup_old_archive_data` borraba en un solo `DELETE` todo lo de `bets_archive`/`tickets_archive` con más de 65 días. Con meses acumulados superaba el `statement_timeout` de PostgREST (`canceling statement due to statement timeout`), y antes de eso el proxy de Vercel ya cortaba el POST a los 4s y devolvía `BACKEND_UNAVAILABLE`.
- **Migración `20261004100730_cleanup_archive_batched_and_db_size_view.sql`**: reemplaza la función por `cleanup_old_archive_data_batch(p_days, p_batch_size)`, que borra un lote por llamada (primero las apuestas y, cuando ya no quedan apuestas viejas, los tickets) y devuelve `{ cutoff_date, bets_deleted, tickets_deleted, done }`. Es el mismo patrón que `archive_data_by_date`. Solo `service_role` tiene `EXECUTE`.
- **`src/settings/`**: `POST /api/private/settings/cleanup` ahora borra **un lote** (5000 filas, 65 días) y responde con el resultado de ese lote. El cliente repite hasta que llega `done: true`. **Cambio incompatible**: la respuesta ya no trae `success` y suma `done`.

#### `total_storage_view` medía de menos
Sumaba solo las tablas de `public` y dejaba afuera auth, storage, otros esquemas y los catálogos. Ahora usa `pg_database_size(current_database())`, que es el tamaño contra el que se aplica el límite del plan de Supabase. Las columnas (`total_bytes`, `total_mb`, `total_gb`) no cambian. Ojo: después de borrar filas, Postgres no achica los archivos (el espacio queda libre para reusar), así que el número no baja enseguida.

### Changed - 2026-09-28 (Polla se separa de QuiniApp)

#### La Polla pasa a ser un sistema propio sobre el mismo deploy de backend
La Polla estaba embebida en QuiniApp: cada jugada era un `tickets` del sistema principal, dependía de sus usuarios, catálogos y tenant, y no había lugar para el rol *jugador*. Ahora es un sistema paralelo con esquema `polla_*`, autenticación propia y su propio frontend (`polla-web/`). Se reutiliza únicamente el proceso Express y la base Supabase.

**El tenant es el capitalist**: una fila de `polla_organizations` = un capitalist, con sus propias quinielas, turnos, usuarios, ediciones, resultados, pozo y liquidación. Dentro de una organización no hay separación: todos ven todas las jugadas (el jugador, anonimizadas); grupo y pasador son filtros, no permisos. Solo el OWNER cruza organizaciones.

- **Migraciones nuevas** (`api/supabase/migrations/`):
  - `20260928100000_polla_drop_legacy.sql`: restaura `generate_winners_and_calculate_accounts` sin la rama de Polla y dropea las tablas, funciones y el tipo de la Polla vieja. Los tickets que generó quedan intactos (ya estaban liquidados).
  - `20260928100100_polla_core_tables.sql`: `polla_organizations`, `polla_groups` (tabla real, no la sub-organización de QuiniApp), `polla_users` (jerarquía `OWNER → CAPITALIST → SUPERADMIN → ADMIN → CASHIER → PLAYER`, con `parent_polla_user_id` para colgar un jugador de su pasador y `credit_balance`), `polla_sessions`, `polla_lotteries` y `polla_schedules`. Triggers que validan que el padre de un jugador sea un CASHIER activo de la misma organización y que el grupo pertenezca a esa organización.
  - `20260928100200_polla_game_tables.sql`: `polla_editions` (con contadores denormalizados `bets_count`/`collected_amount` y `EXCLUDE USING gist` por organización + quiniela + turno + rango de fechas), `polla_results` (carga manual, único por organización), `polla_bets` (sin tabla de tickets: `ticket_number` propio, `cashier_polla_user_id` para la imputación y organización/grupo/nombres denormalizados), `polla_credit_movements` (ledger con `balance_after`) y `polla_current_accounts`.
  - `20260928100300_polla_indexes.sql`: índices parciales que calcan los predicados exactos, incluido el compuesto `(polla_edition_id, created_at DESC, polla_bet_id DESC)` que sirve la paginación keyset del feed, y los dos de liquidación `(cashier_polla_user_id, load_date)` y `(cashier_polla_user_id, hit_date) WHERE winner`. `ANALYZE` al cierre.
  - `20260928100400_polla_functions.sql`: `polla_adjust_credits`, `polla_create_bet` (debita créditos al jugador y le imputa la jugada al pasador padre), `polla_update_bet_numbers`, `polla_delete_bet` (devuelve créditos), `polla_process_edition_hits` (acumulación set-based; solo toca ediciones `ACTIVE` que cubran la fecha, así una edición ya ganada no vuelve a calcularse), `polla_calculate_current_account` (misma fórmula que `calculate_current_account`, con pases y premios tomados directo de `polla_bets`), `polla_update_current_account_recompute`, `polla_cascade_current_account_from_date` y el orquestador `polla_process_results_and_accounts`.
  - `20260928100500_polla_seed_owner.sql`: organización de sistema + usuario OWNER (`owner` / `polla2026`, con `password_reset_required = TRUE`). **Cambiar la contraseña en el primer login.**
  - `20260928100600_fix_polla_create_bet_credit_link.sql`: `polla_create_bet` enlaza el movimiento de crédito con la jugada usando el id que devuelve `polla_adjust_credits`, en vez de buscar "el último movimiento BET sin jugada" del jugador (con dos cargas simultáneas del mismo jugador esa subconsulta podía elegir el movimiento de la otra).
- **Módulo nuevo `api/src/polla/`**: auth propia (cookies `polla_access_token`/`polla_refresh_token`, secretos `POLLA_JWT_SECRET_*` derivados de los de QuiniApp si no se definen), `middleware/` con `isPollaAuthenticated` y un `requirePollaRole(...)` genérico (QuiniApp hace estos chequeos inline en cada router), y los módulos `catalog` (router genérico para organizaciones, grupos, quinielas y turnos), `user` (ABM + créditos), `edition`, `bet`, `result` y `current-account`. Montado en `/api/polla` (público) y `/api/polla/private` (autenticado), registrado **antes** que QuiniApp porque Express matchea por prefijo en orden de registro.
- **Todos los `getAll` paginados**: `page`/`limit` (default 50, máximo 200) con el envelope `IPaginatedResponse` existente; el `COUNT` exacto se pide solo en la primera página y el feed de jugadas acepta además `cursor` (keyset).
- **Visibilidad server-side**: el jugador recibe una proyección recortada (sin nombres, sin pasador, sin organización) salvo en sus propias jugadas y en las ganadoras, y sus filtros se ignoran en el backend. ADMIN y superiores pueden editar o borrar jugadas incluso pasada la fecha límite (`p_force`).
- **Módulos eliminados**: `api/src/polla-edition/` y `api/src/polla-bet/`, y sus rutas en `api/src/router.ts`.
- **`api/.env.example`**: documenta `POLLA_JWT_SECRET_ACCESS`, `POLLA_JWT_SECRET_REFRESH`, `POLLA_JWT_ACCESS_EXPIRATION` y `POLLA_JWT_REFRESH_EXPIRATION` (todos opcionales).


### Added - 2026-09-20 (Juego Polla)

#### Nuevo juego de pozo compartido: Polla
Primer juego del sistema con pozo compartido entre varios ganadores (hasta ahora todo el modelo era premio fijo por apuesta individual). El jugador elige 10 números de 2 cifras (00-99); se juega día a día entre `start_date` y `end_date` de una edición contra los resultados de una quiniela+turno; gana quien primero acumula 10 aciertos (pueden ser varios el mismo día, reparten el pozo en partes iguales).

- **Migraciones nuevas** (`api/supabase/migrations/`):
  - `20260920100000_create_polla_tables.sql`: tablas `polla_editions` (config de una edición: quiniela, turno, `start_date`/`end_date`/`load_limit_date`, `pool_amount`, `ticket_price`, `status`) y `polla_bets` (una jugada = un ticket; `numbers`/`hit_numbers`/`hits` acumulados día a día, datos del pasador denormalizados para no depender de que el ticket de carga siga existiendo). Constraint `EXCLUDE USING gist` (requiere `btree_gist`) evita ediciones con fechas solapadas para la misma quiniela+turno. RLS habilitado en ambas tablas (el backend usa `service_role` y no se ve afectado).
  - `20260920100100_create_polla_bet_rpc.sql`: RPC `create_polla_bet` — cada jugada de 10 números genera su propio ticket (nunca se mezcla con jugadas de quiniela normal), con `total = ticket_price` de la edición.
  - `20260920100200_process_polla_hits.sql`: RPC `process_polla_edition_hits`/`process_polla_editions_for_schedule_date` — acumulan aciertos día a día comparando las 2 últimas cifras de los 20 resultados del día contra los números de cada jugada activa. Al llegar a 10 aciertos, reparte el pozo en partes iguales entre las jugadas ganadoras de ese día y cierra la edición; si se llega a `end_date` sin ganador, la edición queda `FINISHED` sin repartir (el admin decide manualmente sumar el sobrante al pozo de la próxima edición).
  - `20260920100300_hook_polla_into_generate_winners.sql`: engancha el procesamiento de Polla dentro de `generate_winners_and_calculate_accounts`, entre `generate_winners` y `calculate_current_account` — sin tocar ningún archivo TypeScript, `POST /winners/:id?date=` ya dispara todo.
  - **Liquidación**: el pase se imputa el día de carga (ticket normal, ya lo capta `calculate_current_account` de ese día). El premio se paga con un **ticket nuevo** dado de alta el día que se determina el ganador (no retroactivo al día de carga) para que quede incluido en la misma liquidación diaria junto a los demás premios.
- **Módulos nuevos**: `api/src/polla-edition/` (CRUD admin de ediciones, no-CASHIER) y `api/src/polla-bet/` (carga y consulta de jugadas), registrados en `api/src/router.ts` como `/polla_edition` y `/polla_bet`.
- `20260920100400_polla_bet_edit_delete.sql`: soft-delete (`polla_bets.deleted_at/deleted_by`) + RPCs `update_polla_bet_numbers`/`delete_polla_bet` — admin/owner puede editar los 10 números o borrar una jugada mientras no haya pasado `load_limit_date` de la edición y la jugada no sea ganadora (borrar también soft-elimina el ticket asociado). `process_polla_edition_hits` actualizado para ignorar jugadas borradas. Rutas `PUT/DELETE /polla_bet/:id` (no-CASHIER).
- `20260920100500_add_ticket_number_to_polla_bets.sql`: denormaliza `ticket_number` en `polla_bets` (igual que `user_id`/`user_name`) para poder mostrarlo/reportarlo sin JOIN a `tickets`.
- `PollaBetRepository.getAll` acepta `lottery_id`/`schedule_id`/`date` para resolver automáticamente qué ediciones de Polla están vigentes ese día — usado por la pantalla "Jugadas y Aciertos" del frontend para listar también las jugadas de Polla.

### Added - 2026-07-19 (Backdated tickets)

#### `ticketBase` honra la fecha enviada para roles no-cajero
- **`api/src/ticket/helper/ticketBase.ts`**: nueva opción `{ allowCustomDate }`. Cuando es `true` y el `date` del payload cumple `YYYY-MM-DD` (`dateRegex` de helper) y no es futuro (comparado contra hoy en `America/Argentina/Buenos_Aires`), se persiste esa fecha en `date`; en cualquier otro caso se fuerza hoy (comportamiento previo). `created_at` y `ticket_number` siguen generándose SIEMPRE con el timestamp real de creación (rastro de auditoría).
- **`api/src/ticket/controller/ticket.controller.ts`**: `create` pasa `allowCustomDate: !isCashier` — un cajero nunca puede backdatear aunque manipule el payload; defensa en profundidad respecto del guard de UI.
- Sin migración SQL: la RPC `create_ticket_with_bets` ya insertaba `(ticket->>'date')::date`; el server era quien la pisaba.

### Added - 2026-07-19 (Log Sanitization)

#### Sensitive data redaction in error logs (ISO 27001 A.8.15 / A.8.12)
- **`api/src/utils/sanitize-log.ts`** — `sanitizeForLog()` deep-copies any value replacing fields whose key contains `password`, `token`, `secret`, `authorization`, `cookie` or `refresh` (case-insensitive) with `[REDACTED]`. Tests in `sanitize-log.test.ts` (node:test, 6 cases).
- **`api/src/middlewares/error.middleware.ts`** — the error handler now passes `req.body`, `req.params` and `req.query` through `sanitizeForLog` before logging. Previously a failed login logged the plaintext password in the request body.

### Added - 2026-07-18 (Schema Cleanup)

#### Migration `20260718213215_schema_cleanup_indexes_types.sql`
Part 2 of the schema audit (out-of-scope items from the security hardening migration).
- **Dropped 16 redundant indexes**: exact duplicates (`idx_sessions_refresh_token_hash` vs the UNIQUE constraint, `idx_bets_archive_bet_id`/`idx_tickets_archive_ticket_id` vs their PKs), prefixes of wider composite indexes (`idx_bets_schedule_date`, `idx_bets_organization_id`, `idx_bets_user_id`, `idx_tpt_date`, `idx_tpt_date_schedule`, `idx_schedule_lotteries_org_day`, `idx_schedule_lotteries_organization_id`, `idx_schedule_lotteries_org_schedule`, `idx_results_lottery_id`, `idx_results_schedule_id`, `idx_users_username_active`), and low-selectivity boolean indexes (`idx_bets_paid`, `idx_sessions_is_active`). Reduces write amplification on `bets`/`tickets`.
- **Type consistency**: `schedules.created_at/edited_at` converted from `timestamp` to `timestamptz` (values reinterpreted as UTC; JSON output now carries an explicit offset); `bets.prize`, `bets_archive.prize`, `tickets.total_prize`, `tickets_archive.total_prize` converted from bare `numeric` to `numeric(12,2)` to match the other money columns.
- **Dropped legacy `users.password` column** — replaced by `password_hash` long ago; the API only touches `password_hash`. The migration aborts with an exception if any row still holds a non-empty value.
- **Fixed `hard_delete_organization`** — it failed on organizations with expenses (`fk_org_expenses_organization` is `ON DELETE RESTRICT`) because it never deleted `org_expenses`; it also left orphan rows in `bets_archive`/`tickets_archive` (no FK on `organization_id` there). Both now deleted explicitly.

### Added - 2026-07-18 (Security Hardening)

#### Migration `20260718153406_security_hardening_revoke_grants.sql`
Findings from full schema audit of the develop database dump (pre-migration to the new Supabase project). The API talks to the database only with the `service_role` key, so nothing here affects the backend.
- **RLS enabled** on `org_expenses`, `analytics_client_stats`, `analytics_device_stats` — they were the only tables without it while being granted to `anon` (readable/writable through the Data API with the anon key).
- **Dropped `process_bets()`** — legacy winners calculation, no organization awareness, wrong loop bounds for `place = TWENTY` (1..10 instead of 1..20) and REDOUBLE multipliers inconsistent with `calculate_redouble_payout`. Superseded by `generate_winners`.
- **Dropped `pay_ticket(text, uuid)`** — legacy overload without organization filter; `ticket_number` is unique per org, so it could pay another org's ticket.
- **Fixed `pay_ticket(text, uuid, uuid)`** — restored `FOR UPDATE` (lost vs. the legacy version) to serialize concurrent payment attempts; also pinned `search_path`.
- **Pinned `search_path` on `create_ticket_with_bets`** — it is `SECURITY DEFINER` and was the only one without it (search-path hijack risk).
- **Revoked all privileges** on tables/sequences/functions in `public` from `anon` and `authenticated`, plus `EXECUTE` from `PUBLIC` (blocks anon-key RPC calls to `SECURITY DEFINER` functions like `hard_delete_organization`). Default privileges reset so future objects are not auto-granted.

### Added - 2026-06-27 (High Availability)

#### Backup backend / transparent failover (Railway main + Render backup)
- **Health endpoints** — `api/src/health/health.route.ts` (mounted in `api/src/index.ts` before
  auth/csrf/rate-limit/logging):
  - `GET /health` — shallow liveness `{ status, instance, uptime }`. Used by the keep-warm pinger
    and uptime monitors. Reachable directly on the backend host, not only via the Vercel proxy.
  - `GET /health/deep` — verifies Supabase connectivity (cheap `SELECT`), returns 200/503.
- **Job gating** — `api/src/index.ts`: singleton jobs (archive cron + session cleanup) now run only
  when `ENABLE_BACKGROUND_JOBS=true`, so the passive backup doesn't double-execute them. Per-instance
  flush jobs (session monitor + device stats) keep running on every instance so each persists the
  buffer of requests it served (matters when the backup serves traffic during a failover).
- **Keep-warm job** — `api/src/utils/keep-warm.job.ts`: the main instance pings the backup's `/health`
  every 10 min (gated by `ENABLE_BACKGROUND_JOBS`, no-op when `BACKUP_HEALTH_URL` unset) to keep
  Render's free tier from sleeping.
- **New envs** — `api/envs.ts` + `.env.example`: `INSTANCE_NAME` (default `main`),
  `ENABLE_BACKGROUND_JOBS` (default `true`), `BACKUP_HEALTH_URL` (optional).
- **Production start script** — `api/package.json`: added `start: tsx src/index.ts` (no compiled
  dist/ exists and the project uses tsconfig path aliases, so tsx is the runtime, same as dev).
- **Deploy** — `render.yaml` (repo root): free-tier web service for the backup with
  `ENABLE_BACKGROUND_JOBS=false`. **Requires identical JWT secrets, Supabase config and cookie
  settings as Railway** so sessions survive the switch.

### Changed - 2026-05-16 (Rate Limiting)

#### Rate Limit Tuning — CGNAT tolerance
- **`api/src/config/rate-limit.config.ts`**: Adjusted hard caps and slow-down thresholds to prevent false positives for users sharing IPs via CGNAT
  - PRIVATE hard cap: 2000 → 5000 / 5 min (was 15 min)
  - PUBLIC hard cap: 2000 → 3000 / 5 min (was 15 min)
  - LOGIN slow-down: 5 req/5s → 20 req/30s (wider window for fast typers)
  - PUBLIC slow-down: 40 req/10s → 60 req/10s
  - Why: lottery agencies in same ISP area share the same public IP (CGNAT); previous limits triggered disconnections under concurrent normal usage

### Fixed - 2026-05-16

#### Current Account
- **Leave in subtotal drag bug**: When `p_leave_in_subtotal = TRUE`, drag was incorrectly recalculated as `prev_drag + subtotal` (where subtotal already had leave deducted), reducing the drag carry-over by the leave amount
  - Fix: drag always stored as `prev_drag + revenue` regardless of `p_leave_in_subtotal`; only `subtotal` absorbs the leave deduction
  - Migration: `api/supabase/migrations/20260516140000_fix_leave_in_subtotal_drag.sql`
  - Functions fixed: `update_current_account_recompute`, `calculate_current_account`

### Added - 2026-05-16

#### Current Account
- **Leave in subtotal**: New `leave_in_subtotal=true` query param on `PUT /api/private/current_account/:id`
  - When enabled: stores `subtotal = revenue - leave` and `drag = prev_drag + revenue` (leave absorbed in subtotal only)
  - Total changes because subtotal changes; drag carries full revenue forward to subsequent days
  - RPC: `update_current_account_recompute` updated with `p_leave_in_subtotal` param
  - Files: `api/src/current-account/route/current-account.route.ts`, `controller/current-account.controller.ts`, `repository/current-account.repository.ts`

### Added - 2026-05-16 (Security)

#### CSRF Protection
- **CSRF middleware**: `api/src/middlewares/csrf.middleware.ts` — validates `X-Requested-With: XMLHttpRequest` on all state-changing requests (POST/PUT/PATCH/DELETE)
  - Returns 403 `FORBIDDEN` if header is absent
  - Safe methods (GET/HEAD/OPTIONS) bypass the check
  - Applied globally in `api/src/index.ts` after `cookieParser()`
- **Hard-cap rate limiters**: Added permissive `express-rate-limit` alongside slow-down to satisfy CodeQL `js/missing-rate-limiting`
  - Limits: login 100/15min, auth 500/15min, public/private 2000/15min
  - All configurable via env vars (`RATE_LIMIT_*_MAX`)
  - Files: `api/src/config/rate-limit.config.ts`, `api/src/middlewares/rate-limit.middleware.ts`, `api/src/index.ts`

### Changed - 2026-05-16

#### Auth
- **Rate Limiting**: Replaced all rate limiters with silent slow-down middleware (`express-slow-down`)
  - Removed: `loginRateLimiter`, `authRateLimiter`, `publicApiRateLimiter`, `privateApiRateLimiter`
  - Added: slow-down per tier (login: 5 req/5s → 5s delay; auth: 15 req/10s → 3s; public: 40 req/10s → 2s; private: 80 req/10s → 2s)
  - Files: `api/src/config/rate-limit.config.ts`, `api/src/middlewares/rate-limit.middleware.ts`, `api/src/index.ts`
- **Account Lockout**: Removed account locking on failed password attempts
  - Wrong password no longer increments failed attempt counter or locks account
  - Users can enter wrong password unlimited times without any block
  - Removed: `MAX_FAILED_ATTEMPTS`, `LOCKOUT_DURATION` from `session.config.ts`
  - Files: `api/src/auth/controller/auth.controller.ts`, `api/src/config/session.config.ts`

### Changed - 2026-05-02

#### Liquidación Individual — campos manuales expandidos

- **`api/src/current-account/controller/current-account.controller.ts`**: `AllowedManualKeys` ahora incluye `pass`, `successes`, `drag`, `revenue`. El payload de `updateCurrentAccountHandler` pasa estos campos al RPC si vienen en el request.
- **`api/supabase/migrations/20260502120000_update_rpc_manual_override_pass_successes_drag_revenue.sql`**: RPC `update_current_account_recompute` acepta overrides manuales para `pass` (reemplaza cálculo desde tickets), `successes` (reemplaza premios desde tickets), `revenue` (reemplaza subtotal calculado), `drag` (reemplaza cálculo por fee_plus). Si no vienen en `p_props`, el comportamiento anterior se mantiene.
### Fixed - 2026-05-06

#### Archive tickets — jugadas no cargaban en terminal-ticket para tickets viejos

- **`api/src/bet/repository/bet.repository.ts`** — `getAllBets()`: Al buscar el `ticket_id` por `ticket_number`, ahora usa `getTableName(date, 'tickets')` para consultar `tickets_archive` cuando la fecha es antigua. Antes siempre consultaba `tickets`, retornando `null` para tickets archivados y por ende 0 jugadas. También cambia `.single()` por `.maybeSingle()` para evitar error cuando no existe.

### Fixed - 2026-05-06

#### Archive tickets — `bet_order` faltante en RPC y pago desde archivo

- **`api/supabase/migrations/20260506120000_fix_archive_rpc_bet_order.sql`**: Actualiza `ticket_full_json_plpgsql_archive` para incluir `bet_order` en cada bet del JSON (igual que la versión regular desde `20260102194200`). También alinea el `DISTINCT ON` a `(ticket_id, bet_order, schedule_id, lottery_id)`. Sin el `bet_order`, el modal de repetir ticket asignaba la clave `"undefined"` a todas las apuestas y solo guardaba la primera.
- **`api/supabase/migrations/20260506120001_add_pay_ticket_archive.sql`**: Nueva función `pay_ticket_archive(p_ticket_number TEXT, p_user_id UUID, p_organization_id UUID)`. Misma lógica que `pay_ticket` pero opera sobre `tickets_archive` y `bets_archive`. Permite pagar tickets ganadores archivados (> 2 días).
- **`api/src/ticket/repository/ticket.repository.ts`** — `payTicket()`: Si `pay_ticket` RPC lanza `TICKET_NOT_FOUND`, reintenta con `pay_ticket_archive` antes de propagar el error. Así el fallback es transparente para el caller.
- **`api/src/ticket/controller/ticket.controller.ts`** — `paid()`: Eliminado el try/catch roto que bloqueaba el pago de tickets archivados con error `TICKET_ARCHIVED`. El repository ahora maneja el fallback internamente.

### Added - 2026-04-30

#### Cuenta Corriente — recálculo en cascada de días posteriores

- **`api/supabase/migrations/20260430120000_rpc_cascade_current_account_from_date.sql`**: Nueva función `cascade_current_account_from_date(p_from_date_text TEXT, p_organization_id UUID, p_user_id UUID DEFAULT NULL)`. Cuando se actualiza un día pasado, propaga el nuevo `total` y `drag` hacia todos los días siguientes del usuario (o todos los usuarios de la org si `p_user_id` es NULL), actualizando `previous_balance`, `previous_drag`, `total`, `drag` y `leave` (si estaba calculado) en cascada.
- **`api/src/current-account/repository/current-account.repository.ts`**: Nuevo método `cascadeCurrentAccountFromDateHandler(organization_id, date?, user_id?)` que llama al RPC `cascade_current_account_from_date`.
- **`api/src/current-account/controller/current-account.controller.ts`**: `calculateCurrentAccountHandler` llama a cascade después de calcular (scope: todos los usuarios de la org). `updateCurrentAccountHandler` llama a cascade para el usuario específico cuyo registro fue editado. `calculateCurrentAccountNetworkHandler` llama a cascade para cada org en la red.
- **Why**: Al cargar reclamos, pagos o cobros de un día pasado (ej: viernes) en fecha posterior (ej: sábado), el `saldo anterior` del sábado quedaba desactualizado. Ahora cualquier modificación propaga automáticamente el nuevo saldo hacia los días siguientes.

### Fixed - 2026-04-23

#### Archive RPC — statement timeout + single-batch loop
- **`api/src/archive/service/archive.service.ts`**: `archiveOldData` now loops per date until `bets_remaining + tickets_remaining = 0`, passing `p_batch_size: 500` per call. Previous code called the RPC once per date with default batch 5000, which exceeded PostgREST's ~8 s statement timeout on large days.

#### Archive RPC — ambiguous function overload
- **`api/supabase/migrations/20260423061747_drop_archive_data_by_date_single_param.sql`**: Drops `archive_data_by_date(DATE)` left over from migration `20260415`. Migration `20260422` added a two-param overload `(DATE, INTEGER DEFAULT 5000)` with a different signature so Postgres kept both. RPC calls with only `p_date` got "could not choose best candidate function" error. Removing the old overload leaves only the batch-size version.

### Added - 2026-04-21

#### Org Expenses — soporte de grupo

- **`api/supabase/migrations/20260421095647_add_group_id_to_org_expenses.sql`**: Añade columna `group_id TEXT DEFAULT NULL` a `org_expenses`.
- **`api/src/org-expense/repository/org-expense.repository.ts`**: `getByOrgAndDate` filtra por `group_id` (o IS NULL si no se pasa). `create` acepta `group_id`.
- **`api/src/org-expense/controller/org-expense.controller.ts`**: Pasa `group_id` a repository en get y create.
- **`api/src/org-expense/route/org-expense.route.ts`**: Lee `group_id` de query (GET) y body (POST).

### Added - 2026-04-20

#### Cuenta Corriente — endpoint daily-summary
- **`api/src/current-account/repository/current-account.repository.ts`**: Added `getDailySummaryByDateRange` — queries `current_accounts` for all CC fields (pass, successes, claims, subtotal, previous_balance, collections, paid, total, drag, leave), aggregates per date.
- **`api/src/current-account/controller/current-account.controller.ts`**: Added `getDailySummaryByDateRangeHandler` delegating to repository.
- **`api/src/current-account/route/current-account.route.ts`**: Added `GET /daily-summary?date_from&date_to&group_id` — same auth/group scoping as `/totals`. Returns `{ data: { summary: DailySummaryEntry[] } }`.

### Fixed - 2026-04-20

#### Session Management
- **Version mismatch on login**: `signRefreshToken` at login now uses `refresh_token_version + 1` to match the version stored by `rotateRefreshToken`, fixing first-refresh 401 failures that caused users to be logged out every ~13-14 minutes (`api/src/auth/controller/auth.controller.ts`)

### Fixed - 2026-04-19

#### Concurrency and race condition hardening
- **`api/src/auth/controller/auth.controller.ts`**: Check `token_version` from JWT against DB before bcrypt hash comparison. Concurrent refreshes from multiple tabs no longer trigger false `token_reuse_detected` → `revokeAllUserSessions`. Also replaced TOCTOU `countActiveSessions + revokeOldestSession + create` with single `createWithLimit` RPC call.
- **`api/src/auth/repository/auth.repository.ts`**: Removed racy SELECT+UPDATE fallback in `incrementFailedAttempts`. Failed login count is now always atomic via the `increment_failed_attempts` RPC.
- **`api/src/session/cache/session-activity.cache.ts`**: Added `restore()` method for max-timestamp-wins re-merge.
- **`api/src/session/job/session-monitor.job.ts`**: Re-merge activity snapshot back to cache on DB flush failure — prevents mass session expiry on transient Supabase errors.
- **`api/src/session/repository/session.repository.ts`**: Added `createWithLimit()` using `create_session_with_limit` RPC for atomic concurrent-session enforcement.
- **`api/supabase/migrations/20260419100000`**: `batch_update_session_activity` now uses `GREATEST()` to prevent timestamp regression under concurrent flushes from multiple server instances.
- **`api/supabase/migrations/20260419100001`**: `pay_ticket` adds `SELECT ... FOR UPDATE` before UPDATE to serialize concurrent payment attempts and prevent double side-effects.
- **`api/supabase/migrations/20260419100002`**: `create_session_with_limit` RPC initial implementation (contained invalid `SELECT COUNT(*) ... FOR UPDATE` — fixed in 20260419192947).
- **`api/supabase/migrations/20260419192947`**: Fix `create_session_with_limit` — replace invalid `FOR UPDATE` on aggregate with `pg_advisory_xact_lock(hashtext('create_session:' || user_id))`. PostgreSQL does not allow `FOR UPDATE` with aggregate functions; advisory lock serializes concurrent logins for the same user atomically.
- **`api/supabase/migrations/20260419100003`**: `calculate_current_account` acquires `pg_advisory_xact_lock(org:date)` to serialize concurrent bulk liquidations from shared admin accounts.

### Fixed - 2026-04-18

#### Ticket number uniqueness scoped to organization + cashier number suffix
- **Root cause**: `UNIQUE (ticket_number)` was global — different organizations (or different cashiers in same org) creating tickets at the same millisecond caused false unique constraint violations.
- **Fix**: `ticket_number` generation in `api/src/ticket/helper/ticketBase.ts` now appends the cashier's `number` as suffix (e.g. `20260418143025123-42`), making same-org same-millisecond collisions impossible in practice.
- **`helper/request/ticket.request.ts`**: Added `user_number?: number | null` to `INewTicketEntity` — frontend sends cashier's number (handles case where admin creates on behalf of cashier: `cashier?.number ?? user!.number`).
- **`web/src/features/make-plays/provider/MakePlaysProvider.tsx`**: Both payloads include `user_number: cashier?.number ?? user!.number`.
- **`api/src/ticket/helper/ticketBase.ts`**: Uses `ticket.user_number` from the payload to build suffix with dash (format `YYYYMMDDHHmmssSSS-{N}`).
- **`api/supabase/migrations/20260418203053`**: Also drops `ticket_number_numeric_only` constraint and replaces it with `ticket_number_format CHECK (ticket_number ~ '^\d+(-\d+)?$')` to allow the dash-separated suffix.
- **`api/supabase/migrations/20260418203053_fix_unique_ticket_number_per_org.sql`**: Drops global constraint, adds `UNIQUE (ticket_number, organization_id)`.

### Added - 2026-04-16

#### Totales por rango de fechas en Cuenta Corriente
- **`api/src/current-account/repository/current-account.repository.ts`**: Nuevo método `getTotalsByDateRangeHandler(organization_id, date_from, date_to, user_ids?)` — query GROUP BY date sobre `current_accounts` dentro de un rango, con soporte de filtro por `user_ids` (grupos) y red de organizaciones
- **`api/src/current-account/controller/current-account.controller.ts`**: Nuevo método `getTotalsByDateRangeHandler` que delega al repositorio
- **`api/src/current-account/route/current-account.route.ts`**: Nuevo endpoint `GET /totals` con query params `date_from`, `date_to`, `group_id` (opcional). Auto-scope a grupo para ADMIN con grupo asignado. Acceso: todos excepto CASHIER

### Fixed - 2026-04-15

#### Ticket lookup always returning NOT_FOUND
- **Root cause**: `TicketController.get` checked `ticket.organization_id !== organization_id` after calling `repository.getById`, but neither `ticket_full_json_plpgsql` nor `ticket_full_json_plpgsql_archive` include `organization_id` in their JSONB output. So `ticket.organization_id` was always `undefined`, the check always failed, and every ticket ID lookup returned "Ticket no encontrado".
- **Fix**: Removed the redundant check in `api/src/ticket/controller/ticket.controller.ts`. Both RPCs already filter `WHERE ticket_id = p_ticket_id AND organization_id = p_organization_id` in SQL, so any result is already scoped to the correct org.
- **Introduced by**: commit `9a4a007` (feat: implement smart archive query routing system)

### Changed - 2026-04-15

#### Archive job: day-by-day processing
- **Root cause fixed**: archive job was failing because a single `archive_old_data` SP call processed 1.2M+ rows in one transaction, hitting Supabase's `statement_timeout`. The TS fallback also failed because `.delete().in('bet_id', ids)` with 5000 UUIDs exceeded HTTP URL length limits.
- **New approach**: TypeScript fetches distinct dates to archive (`get_dates_to_archive` RPC), then loops oldest-to-newest calling `archive_data_by_date(date)` per day. Each call is scoped to one day's data so it never approaches the timeout.
- **New migration** `20260415080624_archive_by_date.sql`:
  - Drops `archive_old_bets(INTEGER)`, `archive_old_tickets(INTEGER)`, `archive_old_data(INTEGER)`
  - Adds `get_dates_to_archive(p_cutoff_date DATE)` — returns `DATE[]` of distinct dates with data before the cutoff
  - Adds `archive_data_by_date(p_date DATE)` — archives bets then tickets for that date in one transaction, returns `{date, bets_archived, tickets_archived}`
- **`archive.service.ts`**: rewrote `archiveOldData` to loop by day with per-day try/catch; breaks on first failure and reports which date failed. Removed TS manual fallback (`archiveOldBetsManual`, `archiveOldTicketsManual`, `archiveOldDataManual`).
- **`cron.service.ts`**: updated result logging to show per-day breakdown and totals.

### Added - 2026-04-14

#### Ticket Idempotency
- **client_request_id column**: Added nullable UUID column with partial unique index to `tickets` table (`migrations/20260414090510_add_client_request_id_to_tickets.sql`)
- **RPC update**: `create_ticket_with_bets` now accepts optional `p_client_request_id UUID` — returns existing ticket on duplicate key using `ON CONFLICT ... DO NOTHING` instead of inserting again (`migrations/20260414090511_sp_create_ticket_idempotency.sql`)
- **Repository**: `TicketRepository.create` passes `p_client_request_id` to the RPC
