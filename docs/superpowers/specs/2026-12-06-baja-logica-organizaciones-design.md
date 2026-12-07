# Baja lógica de organizaciones y grupos (QuiniApp)

Fecha: 2026-12-06 · Rama: `fix/organizacion-baja-logica` · Tamaño: cambio chico

## Por qué

Borrar una organización en QuiniApp da error. `DELETE /api/private/organization/:id`
llama a la RPC `hard_delete_organization`, que borra físicamente jugadas, tickets,
archivos, usuarios, horarios y quinielas. Medido en local (transacción con rollback,
org de 20 usuarios y 500 mil jugadas): 6,3 s.

- Cada usuario borrado dispara `UPDATE bets SET user_id = NULL` por FK. El índice de
  `bets.user_id` es parcial (`WHERE deleted_at IS NULL`), así que no sirve: seq scan
  de `bets` por usuario (2,7 s).
- Cada horario borrado hace seq scan de `bets` y `bets_archive` por la FK
  `schedule_id` (1,4 s). Mismo problema: índices parciales.
- `bets_archive` y `tickets_archive` se recorren enteras.

La API llega a la base por PostgREST, con un tope de 8 s por sentencia
(`authenticator statement_timeout=8s`). En prod `bets_archive` tiene 3,3 M filas
(1 GB), así que el borrado pasa los 8 s, la base lo cancela y la API responde 500.
Además el mensaje se pierde: el repositorio tira un `PostgrestError` (no es `Error`) y
la respuesta dice "Unknown error".

## Objetivo

Que borrar una organización o un grupo funcione siempre y al instante, y que nadie
de esa organización pueda seguir entrando.

- **No es objetivo:** restaurar organizaciones borradas (los datos quedan, así que se
  puede agregar después), purgar datos viejos, ni tocar Polla (ya borra en forma
  lógica).
- **Sería un fracaso:** que un usuario de la organización borrada siga operando con
  una sesión abierta, o que se pierda historia de otras organizaciones.

## Enfoques considerados

- **A. Baja lógica, como Polla (elegido por el usuario).** Marcar `deleted_at` en la
  org, sus grupos y sus usuarios, y cerrar sesiones. Instantáneo, reversible, no
  toca tablas grandes. Los datos quedan en la base.
- B. Borrado físico más rápido: cambiar índices parciales por completos en `bets` y
  `bets_archive` y reescribir la RPC. Una org grande seguiría cerca de 8 s.
- C. Baja lógica al instante más purga en segundo plano por tandas. Lo más completo y
  lo más caro.

## Diseño

### Base (migración nueva)

RPC `soft_delete_organization(p_org_id uuid) RETURNS uuid[]`, `SECURITY DEFINER`,
solo `service_role`, todo en una transacción:

1. Alcance = la org y sus descendientes activos (`get_organization_descendants`).
2. Usuarios cuyo `group_id` es un grupo del alcance pero cuya `organization_id` queda
   fuera (borrar un grupo): `group_id = organization_id` (convención "sin grupo",
   igual que hoy).
3. Usuarios con `organization_id` en el alcance y `deleted_at IS NULL`:
   `deleted_at = now()`. Libera los nombres de usuario (el único es parcial sobre
   `deleted_at IS NULL`). Es lo mismo que hoy hace el borrado físico: el superadmin
   de un grupo tiene `organization_id` = grupo.
4. Sesiones activas de esos usuarios: `is_active = false`, `revoked_at = now()`,
   `revoked_reason = 'organization_deleted'`.
5. Orgs del alcance: `deleted_at = now()`, `edited_at = now()`. El nombre queda libre
   (el único es parcial).
6. Devuelve los `session_id` revocados.

La org por defecto no se rechaza en la RPC sino en la API (la ruta y
`OrganizationRepository.softDelete`); pgTAP no lo cubre. La RPC toca solo
`organizations`, `users` y `sessions`, que son tablas chicas y van por índice.
`hard_delete_organization` queda como está: la sigue usando el rollback de alta de
org o grupo (org recién creada, sin datos). Ojo: que esté vacía no la hace barata. Su
costo depende del tamaño de las tablas: el `DELETE` sobre `bets` y `bets_archive` por
`organization_id` solo puede usar índices parciales y termina en un recorrido
completo (~1,5 s en local incluso para una org vacía; se estiman 3-4 s en prod y
creciendo). Queda como seguimiento conocido.

### API

- `OrganizationRepository.softDelete(id)` llama a la RPC y devuelve los session ids.
  `delete(id)` (físico) queda solo para el rollback de creación.
- `OrganizationController.delete` usa `softDelete`. Con los ids limpia
  `sessionCache`, `activityCache` y `sseManager.expire` (mismo patrón que
  `logoutSession` con `logoutAll`), e invalida la caché de organizaciones.
- Los errores de Supabase se convierten en `Error` con el mensaje real, para que no
  vuelva a aparecer "Unknown error".

### Web

- La página de Organizaciones muestra el error con `toast.error`, como ya hace
  Grupos. Hoy solo va a la consola.
- El texto "Esta acción no se puede deshacer" queda: desde la UI sigue siendo cierto.

### Verificación

- pgTAP (`api/supabase/tests/database/`): borrar org raíz marca org, grupos y
  usuarios, revoca sesiones y no toca jugadas. Borrar grupo deja a sus miembros
  "sin grupo" y borra a su superadmin. (La org por defecto se rechaza en la API, no
  en la RPC, y no está cubierta por pgTAP.)
- `EXPLAIN` de la RPC sobre perf-org local: sin seq scan sobre tablas grandes.
- Prueba manual en local: borrar org por la API; el usuario con sesión abierta queda
  afuera.
- CHANGELOG de `api/` y `web/`.

## Decisiones mías (a revisar)

- El corte en las otras instancias de la API (el backup de Render) es prácticamente
  inmediato: `isAuthenticated` lee al usuario de la base con `deleted_at IS NULL` en
  cada request. Solo una conexión SSE ya abierta en otra instancia queda viva hasta
  el job de monitor, que corre cada 30 min. Railway, que atiende normalmente, las
  corta al instante.
- Quinielas, horarios y cuenta corriente del grupo u org borrados quedan en la base
  sin uso (nadie los consulta porque la org no aparece). No se limpian.
- Los jobs y crons no recorren organizaciones, así que no hace falta filtrarlos.

## Pendiente aparte

Bloqueo de usuarios en QuiniApp: va en otra rama, con su propio diseño.
