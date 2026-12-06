# Bloqueo de usuarios en QuiniApp: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que un superior pueda bloquear y desbloquear a un usuario de QuiniApp. El bloqueado queda afuera al instante y no vuelve a entrar. Además, la edición de usuarios pasa a aceptar solo campos permitidos y a respetar la jerarquía.

**Architecture:** las reglas de quién gestiona a quién se sacan del blanqueo de contraseña a un helper puro, que usan el blanqueo, el bloqueo y la edición. El endpoint nuevo `PUT /user/:id/disabled` actualiza `disabled`, cierra sesiones (en la base y en memoria) y deja auditoría. El login y el refresh rechazan a los bloqueados. En la web se agrega un botón en la columna "Estado".

**Tech Stack:** Express 5 + supabase-js + zod 4 (API), `node:test` vía `npx tsx --test` (tests de API), React 19 + TanStack Query v5 + react-hot-toast + Vitest (web).

**Spec:** `docs/superpowers/specs/2026-12-06-bloqueo-usuarios-design.md`

## Global Constraints

- Rama `feat/bloqueo-usuarios`. **Antes de empezar, hacer rebase sobre `fix/organizacion-baja-logica`**: este plan reutiliza `expireCachedSessions(sessionIds: string[])` de `api/src/session/helper/expire-cached-sessions.ts`. El PR va a `develop`, después del PR de la baja lógica.
- Sin migración: `users.disabled` ya existe.
- Mensaje para el bloqueado, exacto: `Tu usuario está bloqueado. Consultá con tu administrador.`
- Motivo de revocación: `'user_blocked'`. Eventos de auditoría: `user_blocked`, `user_unblocked` y `login_blocked_user`.
- Si la contraseña es incorrecta, el mensaje sigue siendo el genérico `Usuario o contraseña incorrectos`, aunque el usuario esté bloqueado.
- Desbloquear no toca `locked_until` ni `failed_login_attempts`.
- Jerarquía (menor número = más poder): OWNER 0, CAPITALIST 1, SUPERADMIN 2, ADMIN 3, CASHIER 4.
- Zod ≥ 4.4 rechaza claves ausentes que no tengan `.optional()`: todos los campos del esquema de edición llevan `.optional()`.
- Si se agrega un export de runtime en `helper/`, correr `npm run build --workspace=api` antes de probar la web o Vitest. Si no, los `.js` viejos de `helper/` tapan al `.ts`.
- Antes de escribir código que use supabase-js, zod o TanStack Query, consultar Context7 (CLAUDE.md).
- Actualizar `api/CHANGELOG.md`, `web/CHANGELOG.md` y `helper/CHANGELOG.md` en cada task que los toque (sección `[Unreleased]`, fecha 2026-12-06).

## Review Focus

- **Usuario con el mismo username en dos orgs, uno bloqueado y otro activo:** el activo tiene que seguir entrando. Por eso el login busca primero entre los activos, como hoy. Lo cubre el paso de verificación de la Task 4.
- **Intentar bloquearse a sí mismo, o editarse el propio tipo hacia arriba:** se rechaza. Lo cubren los tests de la Task 2 y la Task 3.
- **Bloqueado con la sesión abierta en otra pestaña:** sale al instante en esta instancia, y el refresh lo rechaza igual. Lo cubre la verificación de la Task 4.
- **ADMIN que hoy edita a un SUPERADMIN:** pasa a recibir 403, y en la web el botón no aparece. Lo cubren los tests de la Task 2 y la Task 5.
- **Body de edición con `password_hash`, `organization_id` o `disabled`:** esos campos se descartan sin error. Lo cubre el test de la Task 3.

---

### Task 1: jerarquía compartida en `helper/`

**Files:**
- Create: `helper/user/user-hierarchy.ts`
- Create: `web/src/__tests__/user-hierarchy.test.ts`
- Modify: `api/src/user/controller/user.controller.ts:22-42` (se borra el `USER_HIERARCHY` local y `canManageUser` usa el helper)
- Modify: `helper/CHANGELOG.md`

**Interfaces:**
- Produces:
  - `USER_HIERARCHY: Record<USER_TYPE, number>`;
  - `canManageUserType(actorType: USER_TYPE, targetType: USER_TYPE): boolean`, que es `true` solo si el actor tiene un número estrictamente menor.

- [ ] **Step 1: Test que falla**, en `web/src/__tests__/user-hierarchy.test.ts` (Vitest, `describe` e `it`):
  - `canManageUserType(OWNER, CAPITALIST) === true`;
  - `canManageUserType(ADMIN, CASHIER) === true`;
  - `canManageUserType(ADMIN, SUPERADMIN) === false`;
  - `canManageUserType(ADMIN, ADMIN) === false`;
  - `canManageUserType(CASHIER, CASHIER) === false`;
  - `canManageUserType(SUPERADMIN, CAPITALIST) === false`.
- [ ] **Step 2: Correr y ver que falla.** Run: `npm run test --workspace web -- user-hierarchy`. Expected: FAIL, no encuentra el módulo `@helper/user/user-hierarchy`.
- [ ] **Step 3: Implementar el helper y hacer que `UserController.canManageUser` delegue en `canManageUserType`.**
- [ ] **Step 4: Build del helper y test.** Run: `npm run build --workspace=api && npm run test --workspace web -- user-hierarchy`. Expected: PASS, 6 casos.
- [ ] **Step 5: CHANGELOG de helper y commit.** `git commit -m "feat(helper): jerarquía de usuarios compartida"`

---

### Task 2: regla de "quién gestiona a quién" en la API y blanqueo refactorizado

**Files:**
- Create: `api/src/user/helper/user-permissions.ts`
- Create: `api/src/user/helper/user-permissions.test.ts`
- Modify: `api/src/user/controller/user.controller.ts` (`resetPassword` usa el helper nuevo, y se agrega `getManageableTarget`)
- Modify: `api/CHANGELOG.md`

**Interfaces:**
- Consumes: `canManageUserType` (Task 1).
- Produces:
  - `assertCanManageUser(actor: { user_id: string; user_type: USER_TYPE; organization_id: string }, target: { user_id: string; user_type: USER_TYPE; organization_id: string }, actorNetworkOrgIds: string[]): void`. Es pura y tira `ForbiddenError`. `actorNetworkOrgIds` es la org del actor más sus descendientes; solo importa para CAPITALIST.
  - `UserController.getManageableTarget(actor, targetUserId: string): Promise<IUserEntityBack>`. Busca al target con `getByIdWithoutOrgRestriction`, busca la red con `getOrganizationDescendants` solo si el actor es CAPITALIST, llama a `assertCanManageUser` y devuelve el target.

Reglas, copiadas de `resetPassword` (`user.controller.ts:146-246`):
- el actor no puede ser el target;
- `canManageUserType` tiene que dar `true`;
- OWNER: un CAPITALIST de cualquier org; el resto, solo si `target.organization_id === actor.organization_id`;
- CAPITALIST: `target.organization_id` tiene que estar en `actorNetworkOrgIds`;
- SUPERADMIN y ADMIN: `target.organization_id === actor.organization_id`;
- CASHIER: nunca.

Mensajes: `No podés gestionar a un usuario de igual o mayor jerarquía`, `Solo podés gestionar usuarios de tu organización` y `No podés gestionarte a vos mismo`.

- [ ] **Step 1: Tests que fallan**, en `user-permissions.test.ts` (`node:test`). Cada caso es `assert.doesNotThrow` o `assert.throws(…, ForbiddenError)`:
  - OWNER bloquea a un CAPITALIST de otra org: ok;
  - OWNER con un CASHIER de otra org: throws;
  - CAPITALIST con un CASHIER de un grupo de su red: ok;
  - CAPITALIST con un CASHIER fuera de la red: throws;
  - ADMIN con un CASHIER de su org: ok;
  - ADMIN con un SUPERADMIN de su org: throws;
  - SUPERADMIN con un ADMIN de otra org: throws;
  - CASHIER con un CASHIER: throws;
  - actor === target (mismo `user_id`): throws, aunque los tipos lo permitieran.
- [ ] **Step 2: Correr y ver que falla.** Run: `cd api && npx tsx --test src/user/helper/user-permissions.test.ts`. Expected: FAIL, no encuentra el módulo.
- [ ] **Step 3: Implementar `assertCanManageUser` y `getManageableTarget`.** Reemplazar en `resetPassword` el bloque de búsqueda del target y validación (líneas 160-246) por `getManageableTarget`. Lo demás del blanqueo no cambia.
- [ ] **Step 4: Correr y ver que pasa.** Run: el mismo comando más `npx tsc --noEmit -p tsconfig.json`. Expected: PASS, 9 casos, y tsc sin errores.
- [ ] **Step 5: CHANGELOG y commit.** `git commit -m "refactor(api): regla de gestión de usuarios compartida"`

---

### Task 3: edición de usuarios con lista blanca y jerarquía

**Files:**
- Create: `helper/schemas/user.schema.ts`
- Create: `api/src/user/helper/update-user.test.ts`
- Modify: `api/src/user/route/user.route.ts:139-167` (`updateUserHandler`)
- Modify: `api/CHANGELOG.md` y `helper/CHANGELOG.md`

**Interfaces:**
- Consumes: `getManageableTarget` (Task 2) y `canManageUserType` (Task 1).
- Produces: `updateUserSchema` (zod `z.object`, que descarta las claves desconocidas). Campos, todos `.optional()`:
  - `number`: int, nullable;
  - `name`: string;
  - `last_name`, `address` y `email`: string, nullable;
  - `phone`: number, nullable;
  - `username`: string;
  - `user_type`: `z.enum(USER_TYPE)`;
  - `cashier_type`: `z.enum(CASHIER_TYPE)`, nullable;
  - `fee` y `fee_plus`: number, nullable;
  - `group_id`: uuid, nullable.

  `user_id` no entra: el id sale de la URL.

- [ ] **Step 1: Tests que fallan**, en `update-user.test.ts` (`node:test`):
  - `updateUserSchema.parse({ name: 'A', password_hash: 'x', organization_id: 'y', disabled: true, locked_until: 'z', user_id: 'u' })` da exactamente `{ name: 'A' }`;
  - `updateUserSchema.parse({})` da `{}`;
  - `parse({ user_type: 'NOPE' })` tira error;
  - `assertCanAssignUserType(ADMIN, CAPITALIST)` tira `ForbiddenError`;
  - `assertCanAssignUserType(ADMIN, CASHIER)` no tira.

  `assertCanAssignUserType(actorType, newType)` se exporta desde `api/src/user/helper/user-permissions.ts` y usa `canManageUserType`.
- [ ] **Step 2: Correr y ver que falla.** Run: `cd api && npx tsx --test src/user/helper/update-user.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar el esquema y `assertCanAssignUserType`, y reescribir `updateUserHandler`:**
  1. `const payload = updateUserSchema.parse(req.body.updateUser)`;
  2. `const target = await this.controller.getManageableTarget(actor, user_id)`;
  3. si viene `payload.user_type`, `assertCanAssignUserType(actor.user_type, payload.user_type)`;
  4. `this.controller.update(user_id, payload, target.organization_id)`.

  El chequeo viejo "Los cajeros no pueden actualizar usuarios" queda cubierto por la regla de CASHIER. `actor` sale de `req.user.user` más `req.organization_id`.
- [ ] **Step 4: Correr tests y tsc.** Expected: PASS, 5 casos. tsc sin errores.
- [ ] **Step 5: CHANGELOG y commit.** En `api/CHANGELOG.md`, bajo `### Security - 2026-12-06`, anotar qué se podía hacer antes (un ADMIN se cambiaba el tipo a CAPITALIST, editaba a un SUPERADMIN, pisaba `password_hash`) y el cambio de comportamiento: un ADMIN ya no edita a un SUPERADMIN. `git commit -m "fix(api): edición de usuarios con lista blanca y jerarquía"`

---

### Task 4: endpoint de bloqueo, login y refresh

**Files:**
- Modify: `api/src/user/route/user.route.ts` (ruta `PUT /:id/disabled` y su handler)
- Modify: `api/src/user/controller/user.controller.ts` (`setDisabled`)
- Modify: `api/src/user/repository/user.repository.ts` (`setDisabled`)
- Modify: `api/src/auth/repository/auth.repository.ts` (`getDisabledUserByUsername`)
- Modify: `api/src/auth/controller/auth.controller.ts` (`loginWithSession` y `refreshToken`)
- Modify: `helper/schemas/user.schema.ts` (`setUserDisabledSchema = z.object({ disabled: z.boolean() })`)
- Modify: `api/CHANGELOG.md`

**Interfaces:**
- Consumes: `getManageableTarget` (Task 2) y `expireCachedSessions` (plan de baja lógica).
- Produces:
  - `PUT /api/private/user/:id/disabled`, con body `{ disabled: boolean }` y respuesta `{ data: { user: IUserEntityFront } }`;
  - `UserController.setDisabled(actor, targetUserId: string, disabled: boolean): Promise<IUserEntityFront>`;
  - `UserRepository.setDisabled(userId: string, disabled: boolean): Promise<IUserEntityBack>`, que actualiza solo `disabled` y `edited_at`;
  - `AuthRepository.getDisabledUserByUsername(username: string): Promise<IUserEntityBack | null>`, con `disabled = true`, `deleted_at IS NULL` y `.limit(1).maybeSingle()`.

- [ ] **Step 1: `setDisabled` en el controller:**
  1. `getManageableTarget`;
  2. `repository.setDisabled`;
  3. si pasa de `false` a `true`: `const ids = sessionCache.getSessionIdsByUserId(id)`, después `sessionRepository.revokeAllUserSessions(id, 'user_blocked')` y después `expireCachedSessions(ids)`;
  4. auditoría `user_blocked` o `user_unblocked`, con `metadata: { admin_user_id, admin_user_type, target_user_type }`, como en `resetPassword`.

  La ruta va antes de `PUT /:id` y valida con `setUserDisabledSchema`.
- [ ] **Step 2: Login.** En `loginWithSession`, dentro del `catch` de `getUserByUsername` (que sigue filtrando `disabled = false`):
  1. `const blocked = await this.repository.getDisabledUserByUsername(username)`;
  2. si existe, tiene `password_hash` y `comparePassword` da `true`: auditoría `login_blocked_user` y `throw new ForbiddenError('Tu usuario está bloqueado. Consultá con tu administrador.')`;
  3. si no, todo sigue como hoy: `login_failed` y el mensaje genérico.
- [ ] **Step 3: Refresh.** En `refreshToken`, después de `getUserById` (`auth.controller.ts:255`): si `userData.disabled`, `sessionRepository.revoke(session.session_id, 'user_blocked')` y `expireCachedSessions([session.session_id])`, y después `throw new UnauthorizedError('Tu usuario está bloqueado. Consultá con tu administrador.')`.
- [ ] **Step 4: tsc, lint y tests de API.** Run: `cd api && npx tsc --noEmit -p tsconfig.json && npx tsx --test src/user/helper/*.test.ts src/session/helper/*.test.ts`. Expected: sin errores y todos PASS.
- [ ] **Step 5: Verificación de punta a punta en local**, con un script tsx en el scratchpad (como la Task 3 del plan de baja lógica):
  1. Crear con `OrganizationController.create` una org "E2E Bloqueo <sufijo>", con un capitalista de contraseña conocida.
  2. Con `UserController.create`, crear en esa org un ADMIN, un SUPERADMIN y un CASHIER con contraseña conocida.
  3. Crear en otra org nueva un CASHIER con el mismo username que el cajero del paso 2.

  Asserts:
  - el cajero inicia sesión y el capitalista lo bloquea con `setDisabled`: su sesión queda `is_active = false` con `revoked_reason = 'user_blocked'`, y el `sessionCache` ya no la tiene;
  - el login del cajero con la contraseña correcta da el mensaje de bloqueado (403);
  - con la contraseña incorrecta da `Usuario o contraseña incorrectos`;
  - el cajero de la otra org (mismo username, activo) inicia sesión bien;
  - el ADMIN intenta `setDisabled` sobre el SUPERADMIN: `ForbiddenError`;
  - el capitalista intenta `setDisabled` sobre sí mismo: `ForbiddenError`;
  - el ADMIN intenta `update` del SUPERADMIN: `ForbiddenError`;
  - el ADMIN intenta `update` de sí mismo con `user_type: CAPITALIST`: `ForbiddenError`;
  - desbloquear (`setDisabled(false)`) y volver a iniciar sesión: ok.

  Al final, dar de baja las dos orgs de prueba con `OrganizationController.delete`. Expected: todos los asserts pasan. Copiar la salida en el PR.
- [ ] **Step 6: CHANGELOG y commit.** `git commit -m "feat(api): bloquear y desbloquear usuarios"`

---

### Task 5: web, botón de bloqueo y botones según jerarquía

**Files:**
- Create: `web/src/hooks/mutations/users/useSetUserDisabled.ts`
- Create: `web/src/components/modals/BlockUserModal.tsx`
- Modify: `web/routes/routes.ts` (`user.disabled: (id: string) => \`${PRIVATE}/user/${id}/disabled\``)
- Modify: `web/src/features/user-list/user-table.tsx` (columna "Estado" y visibilidad de Editar, Contraseña y Bloquear)
- Modify: `web/CHANGELOG.md`

**Interfaces:**
- Consumes: `PUT /api/private/user/:id/disabled` (Task 4) y `canManageUserType` (Task 1). El rol actual sale del mismo hook que ya usa `user-table.tsx` para `canDelete`.
- Produces: `useSetUserDisabled()`, una `useMutation` que hace `apiClient.put(BACKEND_ROUTES.user.disabled(userId), { disabled })`. En `onSuccess` invalida `['users']` y muestra `toast.success('Usuario bloqueado' | 'Usuario desbloqueado')`. En `onError`, `toast.error(error.message)`. Mismo patrón que `useUnlockUser.ts`.

- [ ] **Step 1: Hook, ruta y modal.** `BlockUserModal` toma como modelo a `UnlockUserModal.tsx`, con props `{ isOpen, onClose, user, onConfirm(userId, disabled), isPending }`. Textos exactos:
  - para bloquear: título "Bloquear usuario"; cuerpo `¿Bloquear a {nombre}? No va a poder entrar hasta que lo desbloquees. Si está conectado, se le cierra la sesión.`; botón "Bloquear";
  - para desbloquear: título "Desbloquear usuario"; cuerpo `¿Desbloquear a {nombre}? Va a poder volver a entrar.`; botón "Desbloquear".
- [ ] **Step 2: Columna "Estado".**
  - Texto: si `user.disabled`, "Bloqueado" en rojo; si `locked_until > now`, "Bloqueo por intentos" junto al botón actual de desbloquear cuenta; si no, "Activo".
  - Si `canManageUserType(role, user.user_type)`, sumar un botón con ícono `Lock` (bloquear) o `LockOpen` (desbloquear, solo cuando `disabled`), que abre `BlockUserModal`.
  - Mostrar los botones Editar y Contraseña solo si `canManageUserType(role, user.user_type)`. En las demás filas, la celda queda vacía.
- [ ] **Step 3: Typecheck, lint y tests de la web.** Run: `npm run build --workspace=api && npm run lint --workspace web && npx tsc --noEmit -p web/tsconfig.app.json && npm run test --workspace web`. Expected: sin errores y todos PASS.
- [ ] **Step 4: Prueba en el navegador en local** (API + Vite, Playwright con el chromium de la memoria de testing local). Iniciar sesión con el capitalista del script de la Task 4 y bloquear al cajero desde la tabla:
  - el estado pasa a "Bloqueado";
  - en otra ventana, el cajero logueado queda afuera;
  - en el login, el cajero ve `Tu usuario está bloqueado. Consultá con tu administrador.`.

  Iniciar sesión como el ADMIN: en la fila del SUPERADMIN no aparecen Editar, Contraseña ni Bloquear. Expected: las tres cosas se ven así. Guardar capturas en el scratchpad.
- [ ] **Step 5: CHANGELOG de web y commit.** `git commit -m "feat(web): bloquear y desbloquear usuarios desde la tabla"`
