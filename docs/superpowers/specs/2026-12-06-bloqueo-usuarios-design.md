# Bloqueo de usuarios en QuiniApp

Fecha: 2026-12-06 · Rama: `feat/bloqueo-usuarios` · Tamaño: cambio chico

## Por qué

Lo mismo que Polla: un superior bloquea a un usuario para que no entre a QuiniApp
hasta que lo desbloquee.

## Qué hay hoy

- `users.disabled` ya existe. El login ya rechaza a los deshabilitados, pero con el
  mensaje de contraseña incorrecta. En la base local nadie está deshabilitado.
- No hay endpoint ni botón para bloquear.
- Si lo bloquearan hoy, la sesión abierta seguiría andando y el refresh no mira
  `disabled`.
- `PUT /user/:id` hace `update({ ...payload })` con el body tal cual llega, así que
  hoy cualquiera que no sea cajero puede tocar `disabled` (y otros campos, ver
  "Seguridad").
- La tabla de usuarios ya tiene la columna "Estado": muestra "Activo" o el botón
  para desbloquear el bloqueo temporal por intentos fallidos.

## Objetivo

- **Objetivos:** bloquear y desbloquear a una persona; que el bloqueado quede afuera
  al instante y no pueda volver a entrar.
- **No es objetivo:** la cascada (decidido: solo la persona). Bloquear a un Admin no
  frena a sus cajeros. Tampoco se cambian datos: tickets, cuenta corriente y
  reportes del bloqueado siguen igual, y el staff puede seguir editándolo,
  blanquearle la contraseña o eliminarlo.
- **Sería un fracaso:** que el bloqueado siga operando con una sesión abierta, que
  alguien bloquee a un superior o a sí mismo, o que el login le revele a un extraño
  que un usuario existe.

## Enfoques considerados

- **A. Endpoint dedicado, como Polla (elegido).** `PUT /user/:id/disabled` con
  jerarquía, cierre de sesiones y auditoría. El botón va en la columna "Estado".
- B. Un check "Bloqueado" en el modal de edición, por el `PUT` general. Más barato,
  pero el `PUT` no tiene jerarquía ni cierra sesiones: habría que meterle esa
  lógica igual.

## Diseño

### Quién puede bloquear

Las mismas reglas que blanquear la contraseña (`UserController.resetPassword`).
Cada nivel bloquea solo a los de abajo: OWNER → CAPITALIST de cualquier org y
SUPERADMIN, ADMIN y CASHIER de su org; CAPITALIST → los de su org y grupos;
SUPERADMIN y ADMIN → los de abajo de su org; CASHIER → nadie. Nadie se bloquea a sí
mismo. Esas reglas se sacan a un helper compartido (`assertCanManageUser`) para que
blanqueo y bloqueo no se separen. **Esto lo decidí yo:** "quien puede editar" hoy no
tiene jerarquía (ver "Seguridad"), así que tomo la regla del blanqueo, que es la que
sí la tiene.

### API

- `PUT /api/private/user/:id/disabled` con `{ disabled: boolean }` (zod).
  1. Valida permisos con el helper.
  2. Actualiza solo `disabled` y `edited_at`.
  3. Si pasa a bloqueado: `revokeAllUserSessions(id, 'user_blocked')` y limpia
     `sessionCache`, `activityCache` y `sseManager.expire`, igual que `logoutAll`. El
     front recibe el aviso de sesión vencida y sale.
  4. Auditoría: `user_blocked` o `user_unblocked`, con quién lo hizo.
  5. Devuelve el usuario.
- **Login:** se busca el usuario sin filtrar `disabled`. Primero se valida la
  contraseña, igual que hoy. Si es correcta y el usuario está bloqueado, responde
  403 con "Tu usuario está bloqueado. Consultá con tu administrador." Si es
  incorrecta, sigue el mensaje genérico y cuenta el intento. Así un extraño no se
  entera de qué usuarios existen. Auditoría: `login_blocked_user`.
- **Refresh:** si el usuario está bloqueado, rechaza y revoca la sesión (defensa
  extra por si quedó alguna).
- **`PUT /user/:id`:** se descarta `disabled` del body. Bloquear pasa solo por el
  endpoint nuevo.
- Desbloquear no toca `locked_until` ni `failed_login_attempts`: el bloqueo por
  intentos sigue siendo aparte.

### Web

La columna "Estado" de la tabla de usuarios queda así:

```
Estado
────────────────────────────────────────────
Activo                          [🔒 Bloquear]
● Bloqueado (rojo)              [🔓 Desbloquear]
Bloqueo por intentos  [desbloquear cuenta]  [🔒 Bloquear]
```

- El botón aparece solo si la jerarquía lo permite. Si no, se ve solo el estado.
- Abre un modal de confirmación: "¿Bloquear a Juan? No va a poder entrar hasta que
  lo desbloquees. Si está conectado, se le cierra la sesión."
- Mutación TanStack `useSetUserDisabled`, que invalida la lista de usuarios y
  muestra un toast con el resultado.
- El login ya muestra el mensaje que manda la API. Hay que verificar que muestre el
  del 403.

### Verificación

- Vitest (`web/src/__tests__/`): la regla de jerarquía que decide si se ve el botón.
- Prueba en local por la API (script tsx o Playwright):
  - bloquear corta la sesión abierta;
  - el login con la contraseña correcta da el mensaje de bloqueado;
  - con la contraseña incorrecta da el mensaje genérico;
  - un ADMIN no puede bloquear a un SUPERADMIN;
  - nadie se bloquea a sí mismo;
  - desbloquear vuelve a dejar entrar.
- No hay migración: la columna ya existe.
- CHANGELOG de `api/`, `web/` y `helper/` (si cambia el helper de jerarquía).

## Seguridad (hallazgo, aparte del bloqueo)

`PUT /api/private/user/:id` guarda el body sin filtrar. El tipo `IUpdateUserEntity`
excluye `password_hash`, `organization_id`, `locked_until` y otros, pero solo en
TypeScript: en ejecución pasa todo. Tampoco valida jerarquía. Hoy un ADMIN, dentro de
su org, puede:

- cambiarse a sí mismo `user_type` a CAPITALIST;
- editar a un SUPERADMIN;
- pisar el `password_hash` de otro usuario.

Decidido por el usuario (2026-12-06): se incluyen los dos arreglos en esta rama.

1. **Lista blanca de campos:** número, nombre, apellido, dirección, teléfono, email,
   usuario, tipo, tipo de cajero, comisión, deje y grupo. Valida con zod y descarta el
   resto. Esto incluye `disabled`, que solo cambia por el endpoint nuevo.
2. **Jerarquía en la edición:** se edita solo a usuarios de nivel menor y dentro del
   alcance del helper `assertCanManageUser` (el mismo del blanqueo y el bloqueo). No
   se puede asignar un tipo de igual o mayor nivel que el propio. Esto cambia
   comportamiento: hoy un ADMIN puede editar a un SUPERADMIN, y deja de poder.
   La edición solo se usa desde la tabla de usuarios (`UpdateUserModal`). Ahí los
   botones Editar, Contraseña y Bloquear aparecen solo en las filas que el usuario
   puede gestionar. Las demás muestran solo los datos.
