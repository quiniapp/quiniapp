# Baja lógica de organizaciones: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que `DELETE /api/private/organization/:id` haga una baja lógica instantánea (org, grupos, usuarios y sesiones), en lugar del borrado físico que hoy pasa los 8 s de PostgREST.

**Architecture:** una RPC nueva, `soft_delete_organization`, marca `deleted_at` en las orgs del alcance y en sus usuarios, cierra sus sesiones y devuelve los `session_id` cerrados. La API la llama, limpia las cachés de sesión en memoria y avisa por SSE. `hard_delete_organization` queda solo para el rollback del alta.

**Tech Stack:** Postgres 17 (Supabase, plpgsql, pgTAP), Express 5 + supabase-js (API), React 19 + TanStack Query v5 + react-hot-toast (web).

**Spec:** `docs/superpowers/specs/2026-12-06-baja-logica-organizaciones-design.md`

## Global Constraints

- Rama `fix/organizacion-baja-logica` (sale de `develop`). El PR va a `develop`.
- No se edita ninguna migración aplicada. Va una migración nueva: `api/supabase/migrations/20261206202125_soft_delete_organization.sql`.
- La RPC es `SECURITY DEFINER`, con `SET search_path = public`. Se le saca el permiso a `public` y se le da a `service_role`, igual que en `20260402202745_update_hard_delete_group_id_to_org_id.sql`.
- El motivo de revocación es exactamente `'organization_deleted'`.
- La convención "sin grupo" es `group_id = organization_id`.
- La org por defecto (`DEFAULT_ORG_ID` de `envs`) se rechaza en la API, antes de llamar a la RPC.
- Antes de escribir código que use supabase-js, zod o TanStack Query, consultar Context7 (CLAUDE.md).
- Actualizar `api/CHANGELOG.md` y `web/CHANGELOG.md` (formato Keep a Changelog, sección `[Unreleased]`, fecha 2026-12-06).
- Docker Desktop tiene que estar corriendo para la base local (`docker exec supabase_db_api psql -U postgres -d postgres`).

## Review Focus

- **Borrar un grupo, no una org raíz:** sus miembros quedan "sin grupo" y siguen activos. Solo se borra a su superadmin (`organization_id` = grupo). Lo cubre el test pgTAP de la Task 1.
- **Org ya borrada o id inexistente:** debe dar un error claro, no un "éxito" vacío. Lo cubre el test `throws_ok` de la Task 1, y la Task 2 lo mapea a 404.
- **Volver a crear una org o usuarios con el mismo nombre** después de borrar: tiene que poder hacerse. Lo cubre el test `lives_ok` de la Task 1.
- **Usuario conectado durante el borrado:** queda afuera al instante en esta instancia. Lo cubre el test de `expireCachedSessions` (Task 2) y la verificación de punta a punta (Task 3).
- **Datos de otra org:** no se tocan. Lo cubre el test de org ajena en la Task 1.

---

### Task 1: RPC `soft_delete_organization` y tests pgTAP

**Files:**
- Create: `api/supabase/migrations/20261206202125_soft_delete_organization.sql`
- Create: `api/supabase/tests/database/300_soft_delete_organization.test.sql`
- Modify: `api/CHANGELOG.md`

**Interfaces:**
- Produces: `public.soft_delete_organization(p_org_id uuid) RETURNS uuid[]`, con los `session_id` revocados (array vacío si no había sesiones). Si la org no existe o ya está borrada, `RAISE EXCEPTION 'Organización no encontrada' USING ERRCODE = 'P0002'`.

- [ ] **Step 1: Escribir el test pgTAP que falla**

`300_soft_delete_organization.test.sql`, con la estructura de `000_polla_smoke.test.sql`: `BEGIN`, `CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions`, `plan(n)`, `finish()`, `ROLLBACK`.

Datos, con UUIDs fijos:
- org raíz `R`, grupo `G` (`parent_organization_id = R`) y org ajena `X`;
- en `R`: capitalista `cap`, cajero `caj` con `group_id = G`, y cajero `libre` con `group_id = R`;
- superadmin `sup`, con `organization_id = G` y `group_id = G`;
- usuario `ajeno`, en `X`;
- una sesión activa para `cap`, `caj`, `sup` y `ajeno`.

Columnas obligatorias: `sessions(user_id, organization_id, expires_at, refresh_token_hash)`, `users(name, user_type, organization_id, group_id)` y `organizations(name)`.

Escenario 1, borrar el grupo (`SELECT soft_delete_organization(G)`):
- `G.deleted_at IS NOT NULL` y `R.deleted_at IS NULL`;
- `caj`: `group_id = R` y `deleted_at IS NULL`;
- `sup.deleted_at IS NOT NULL`, y su sesión queda `is_active = false` con `revoked_reason = 'organization_deleted'`;
- la RPC devolvió exactamente 1 `session_id`;
- la sesión de `caj` sigue activa.

Escenario 2, borrar la raíz (`SELECT soft_delete_organization(R)`):
- `R.deleted_at IS NOT NULL`;
- `cap`, `caj` y `libre` tienen `deleted_at IS NOT NULL`;
- las sesiones de `cap` y `caj` quedan inactivas, y la RPC devolvió 2 ids;
- `X`, `ajeno` y su sesión no cambian;
- `lives_ok`: insertar en `R2` (org nueva) un usuario con el mismo `username` que `cap`, y crear otra org con el mismo `name` que `R`.

Escenario 3, errores:
- `throws_ok('SELECT soft_delete_organization(R)', 'P0002')`, porque ya está borrada;
- lo mismo con `gen_random_uuid()`.

Escenario 4, permisos:
- `function_privs_are('public', 'soft_delete_organization', ARRAY['uuid'], 'anon', ARRAY[]::text[])`;
- lo mismo para `authenticated`.

- [ ] **Step 2: Correr el test y ver que falla**

Run: `cd api && npx supabase test db`
Expected: FAIL en `300_soft_delete_organization.test.sql`, con `function soft_delete_organization(uuid) does not exist`.

- [ ] **Step 3: Escribir la migración**

Cuerpo plpgsql, en este orden y en una sola función:
1. `v_scope uuid[] := ARRAY(SELECT organization_id FROM get_organization_descendants(p_org_id))`. Esa función ya excluye las orgs con `deleted_at`. Si `cardinality(v_scope) = 0`, levantar la excepción P0002.
2. Miembros de otro alcance: `UPDATE users SET group_id = organization_id, edited_at = now() WHERE group_id = ANY(v_scope) AND NOT (organization_id = ANY(v_scope)) AND deleted_at IS NULL`.
3. Sesiones: `UPDATE sessions SET is_active = false, revoked_at = now(), revoked_reason = 'organization_deleted' WHERE is_active AND user_id IN (SELECT user_id FROM users WHERE organization_id = ANY(v_scope) AND deleted_at IS NULL)`. Juntar los ids con `RETURNING session_id` en un CTE y `array_agg`.
4. Usuarios: `UPDATE users SET deleted_at = now(), edited_at = now() WHERE organization_id = ANY(v_scope) AND deleted_at IS NULL`.
5. Orgs: `UPDATE organizations SET deleted_at = now(), edited_at = now() WHERE organization_id = ANY(v_scope)`.
6. `RETURN coalesce(v_sessions, '{}')`.

Al principio del archivo va un comentario con el porqué: el borrado físico pasa los 8 s y la baja lógica imita a Polla. Al final: `REVOKE ALL ... FROM public; GRANT EXECUTE ... TO service_role;`. Empezar el archivo con `DROP FUNCTION IF EXISTS public.soft_delete_organization(uuid);`.

- [ ] **Step 4: Aplicar en local y correr los tests**

Run: `cd api && npx supabase migration up --local && npx supabase test db`. Si esa forma no aplica, usar `npx supabase db push --db-url postgresql://postgres:postgres@127.0.0.1:54322/postgres`. No hacer `supabase stop` ni `start`: el stack local está en PG15 (ver la memoria `supabase-local-stack-pg15`).
Expected: aplica 1 migración. Todos los archivos pasan, incluido `300_soft_delete_organization.test.sql`.

- [ ] **Step 5: Revisar el plan sobre una org con volumen**

Run (como `supabase_admin`, con `auto_explain`, igual que en el diagnóstico): `BEGIN; SELECT soft_delete_organization('f5b7b84b-35bf-403f-9908-ecf4b9fc0315'); ROLLBACK;`, con `\timing on`.
Expected: menos de 100 ms. No hay `Seq Scan` sobre `bets`, `bets_archive`, `tickets` ni `tickets_archive`: la RPC no las toca.

- [ ] **Step 6: CHANGELOG y commit**

En `api/CHANGELOG.md`, bajo `### Fixed - 2026-12-06 (borrar organización)`, anotar:
- la causa, con las cifras: 6,3 s en local, el tope de 8 s de `authenticator` y `bets_archive` de 3,3 M filas en prod;
- la RPC nueva y que `hard_delete_organization` queda solo para el rollback;
- el orden de despliegue: primero `db push`, después la API.

```bash
git add api/supabase/migrations/20261206202125_soft_delete_organization.sql api/supabase/tests/database/300_soft_delete_organization.test.sql api/CHANGELOG.md
git commit -m "fix(api): RPC soft_delete_organization para la baja lógica"
```

---

### Task 2: la API usa la baja lógica y corta las sesiones en memoria

**Files:**
- Create: `api/src/session/helper/expire-cached-sessions.ts`
- Create: `api/src/session/helper/expire-cached-sessions.test.ts`
- Modify: `api/src/organization/repository/organization.repository.ts` (agregar `softDelete`)
- Modify: `api/src/organization/controller/organization.controller.ts:166-174` (`delete`)
- Modify: `api/src/organization/route/organization.route.ts` (catch de `deleteHandler`)
- Modify: `api/CHANGELOG.md`

**Interfaces:**
- Consumes: la RPC de la Task 1.
- Produces:
  - `expireCachedSessions(sessionIds: string[]): void`, que por cada id llama a `sessionCache.delete`, `activityCache.delete` y `sseManager.expire`. El plan de bloqueo de usuarios la reutiliza.
  - `OrganizationRepository.softDelete(id: string): Promise<string[]>`.

- [ ] **Step 1: Escribir el test que falla**

`expire-cached-sessions.test.ts`, con `node:test` y `node:assert/strict`, como `src/utils/keyset.test.ts`. El test `limpia sesionCache y activityCache de los ids dados y no toca otros`:
1. `sessionCache.set('s1', …)`, `sessionCache.set('s2', …)` y `activityCache.mark('s1', new Date())`;
2. `expireCachedSessions(['s1'])`;
3. assert: `sessionCache.get('s1') === undefined`, `activityCache.get('s1') === undefined` y `sessionCache.get('s2')` definido.

Un segundo test, `no falla con lista vacía ni con ids desconocidos`, llama a `expireCachedSessions([])` y a `expireCachedSessions(['nope'])`.

- [ ] **Step 2: Correr el test y ver que falla**

Run: `cd api && npx tsx --test src/session/helper/expire-cached-sessions.test.ts`
Expected: FAIL, `Cannot find module './expire-cached-sessions'`.

- [ ] **Step 3: Implementar `expireCachedSessions`**, y reemplazar con ella el bucle de `AuthController.logoutSession` (rama `logoutAll`, `src/auth/controller/auth.controller.ts:313-318`) para que haya un solo lugar.

- [ ] **Step 4: Correr el test y ver que pasa**

Run: `cd api && npx tsx --test src/session/helper/expire-cached-sessions.test.ts`
Expected: PASS, 2 tests.

- [ ] **Step 5: Implementar `softDelete` y cambiar `delete` en el controller**

- **Repositorio:** si `id === DEFAULT_ORG_ID`, tirar `ForbiddenError('No se puede eliminar la organización por defecto')`. Después, `supabase.rpc('soft_delete_organization', { p_org_id: id })`. Si el error trae `code === 'P0002'`, tirar `NotFoundError('Organización')`. Con cualquier otro error, `new Error(error.message)`: así no vuelve el "Unknown error". Devuelve `data ?? []`.
- **Controller:** `const sessionIds = await this.repository.softDelete(organization_id); expireCachedSessions(sessionIds); invalidateOrganizations();`.
- **Route, catch de `deleteHandler`:** si el error es `AppError` (`@helper/errors`), responder `err.statusCode` con `{ error: { error: err.errorCode, message: err.message } }`. Si no, el 500 de siempre.
- `repository.delete` (físico) no cambia: lo sigue usando el rollback de `create` y de `createSubOrganization`.

- [ ] **Step 6: Lint, build y commit**

Run: `cd api && npx eslint src/organization src/session src/auth --ext .ts && npx tsc --noEmit -p tsconfig.json`
Expected: sin errores. Si `eslint` se queja de `.js` viejos, lintear solo `.ts`.

Anotar en `api/CHANGELOG.md`, misma sección: `softDelete`, `expireCachedSessions`, que el 404 es para una org ya borrada y que ahora se ve el mensaje real.

```bash
git add api/src/session/helper api/src/organization api/src/auth/controller/auth.controller.ts api/CHANGELOG.md
git commit -m "fix(api): borrar organización hace baja lógica y corta sesiones"
```

---

### Task 3: aviso de error en la web y verificación de punta a punta

**Files:**
- Modify: `web/src/features/organizations/index.tsx:130-140` (`handleConfirmDelete`)
- Modify: `web/CHANGELOG.md`

- [ ] **Step 1: `toast.error` en `handleConfirmDelete`**

En el `catch`, `toast.error(error instanceof Error ? error.message : 'Error al eliminar organización')`, con `import toast from 'react-hot-toast'`, como en `web/src/features/groups/index.tsx:153`. Dejar el `console.error`.

- [ ] **Step 2: Typecheck y lint de la web**

Run: `npm run lint --workspace web && npx tsc --noEmit -p web/tsconfig.app.json`
Expected: sin errores nuevos.

- [ ] **Step 3: Verificación de punta a punta en local, con un script en el scratchpad**

Script tsx, con imports por ruta absoluta y `async main()`. Correrlo desde `api/` con `npx tsx --tsconfig tsconfig.json <script>`, como dice la memoria de testing local. Pasos:
1. `OrganizationController.create`: org "E2E Baja <sufijo>", con un capitalista de contraseña conocida.
2. `AuthController.loginWithSession` con ese capitalista, y guardar el `session_id`.
3. `OrganizationController.delete(orgId)`.
4. Assert en la base:
   - la org tiene `deleted_at`;
   - el capitalista tiene `deleted_at`;
   - la sesión está `is_active = false` con `revoked_reason = 'organization_deleted'`;
   - `getAll()` ya no lista la org;
   - `loginWithSession` con el mismo usuario y contraseña da `Usuario o contraseña incorrectos`.
5. `OrganizationController.delete(orgId)` otra vez: `NotFoundError`.

Expected: todos los asserts pasan. Copiar la salida en el resumen del PR.

- [ ] **Step 4: CHANGELOG de web y commit**

```bash
git add web/src/features/organizations/index.tsx web/CHANGELOG.md
git commit -m "fix(web): mostrar el error al eliminar una organización"
```
