-- Baja lógica de organizaciones: soft_delete_organization marca la org y sus
-- sub-organizaciones, da de baja a sus usuarios, revoca sus sesiones y suelta
-- a los miembros de otro alcance que estaban en un grupo borrado.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(29);

-- Datos. R = raíz, G = grupo (hijo de R), X = org ajena, R2 = org nueva.
INSERT INTO organizations (organization_id, name, parent_organization_id) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'Soft R', NULL),
  ('a0000000-0000-0000-0000-000000000002', 'Soft G', 'a0000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000003', 'Soft X', NULL);

INSERT INTO users (user_id, name, username, user_type, organization_id, group_id, number, cashier_type, fee, fee_plus) VALUES
  -- capitalista de R, sin grupo
  ('b0000000-0000-0000-0000-000000000001', 'cap', 'soft_cap', 'CAPITALIST',
   'a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', NULL, NULL, NULL, NULL),
  -- cajero de R dentro del grupo G
  ('b0000000-0000-0000-0000-000000000002', 'caj', 'soft_caj', 'CASHIER',
   'a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002', 9001, 'PC', 0, 0),
  -- cajero de R sin grupo
  ('b0000000-0000-0000-0000-000000000003', 'libre', 'soft_libre', 'CASHIER',
   'a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 9002, 'PC', 0, 0),
  -- superadmin del grupo G
  ('b0000000-0000-0000-0000-000000000004', 'sup', 'soft_sup', 'SUPERADMIN',
   'a0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002', NULL, NULL, NULL, NULL),
  -- usuario de la org ajena X
  ('b0000000-0000-0000-0000-000000000005', 'ajeno', 'soft_ajeno', 'CAPITALIST',
   'a0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000003', NULL, NULL, NULL, NULL);

INSERT INTO sessions (session_id, user_id, organization_id, expires_at, refresh_token_hash) VALUES
  ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', now() + interval '1 day', 'soft-h-cap'),
  ('c0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', now() + interval '1 day', 'soft-h-caj'),
  ('c0000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000002', now() + interval '1 day', 'soft-h-sup'),
  ('c0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000003', now() + interval '1 day', 'soft-h-ajeno');

-- Escenario 1: borrar el grupo G.
CREATE TEMP TABLE ret1 AS
  SELECT soft_delete_organization('a0000000-0000-0000-0000-000000000002') AS ids;

SELECT isnt(
  (SELECT deleted_at FROM organizations WHERE organization_id = 'a0000000-0000-0000-0000-000000000002'),
  NULL, 'G queda con deleted_at');
SELECT is(
  (SELECT deleted_at FROM organizations WHERE organization_id = 'a0000000-0000-0000-0000-000000000001'),
  NULL, 'R sigue activa');
SELECT is(
  (SELECT group_id FROM users WHERE user_id = 'b0000000-0000-0000-0000-000000000002'),
  'a0000000-0000-0000-0000-000000000001'::uuid, 'caj vuelve a group_id = R');
SELECT is(
  (SELECT deleted_at FROM users WHERE user_id = 'b0000000-0000-0000-0000-000000000002'),
  NULL, 'caj sigue activo');
SELECT isnt(
  (SELECT deleted_at FROM users WHERE user_id = 'b0000000-0000-0000-0000-000000000004'),
  NULL, 'sup queda dado de baja');
SELECT is(
  (SELECT is_active FROM sessions WHERE session_id = 'c0000000-0000-0000-0000-000000000004'),
  false, 'la sesión de sup queda inactiva');
SELECT is(
  (SELECT revoked_reason FROM sessions WHERE session_id = 'c0000000-0000-0000-0000-000000000004'),
  'organization_deleted', 'motivo de revocación organization_deleted');
SELECT is(
  (SELECT cardinality(ids) FROM ret1), 1, 'la RPC devolvió 1 session_id');
SELECT is(
  (SELECT ids[1] FROM ret1),
  'c0000000-0000-0000-0000-000000000004'::uuid, 'y es el de la sesión de sup');
SELECT is(
  (SELECT is_active FROM sessions WHERE session_id = 'c0000000-0000-0000-0000-000000000002'),
  true, 'la sesión de caj sigue activa');

-- Escenario 2: borrar la raíz R.
CREATE TEMP TABLE ret2 AS
  SELECT soft_delete_organization('a0000000-0000-0000-0000-000000000001') AS ids;

SELECT isnt(
  (SELECT deleted_at FROM organizations WHERE organization_id = 'a0000000-0000-0000-0000-000000000001'),
  NULL, 'R queda con deleted_at');
SELECT is(
  (SELECT count(*)::int FROM users
    WHERE user_id IN ('b0000000-0000-0000-0000-000000000001',
                      'b0000000-0000-0000-0000-000000000002',
                      'b0000000-0000-0000-0000-000000000003')
      AND deleted_at IS NOT NULL),
  3, 'cap, caj y libre quedan dados de baja');
SELECT is(
  (SELECT count(*)::int FROM sessions
    WHERE session_id IN ('c0000000-0000-0000-0000-000000000001',
                         'c0000000-0000-0000-0000-000000000002')
      AND is_active = false AND revoked_reason = 'organization_deleted'),
  2, 'las sesiones de cap y caj quedan revocadas');
SELECT is(
  (SELECT cardinality(ids) FROM ret2), 2, 'la RPC devolvió 2 session_id');
SELECT is(
  (SELECT deleted_at FROM organizations WHERE organization_id = 'a0000000-0000-0000-0000-000000000003'),
  NULL, 'X no cambia');
SELECT is(
  (SELECT deleted_at FROM users WHERE user_id = 'b0000000-0000-0000-0000-000000000005'),
  NULL, 'ajeno no cambia');
SELECT is(
  (SELECT is_active FROM sessions WHERE session_id = 'c0000000-0000-0000-0000-000000000005'),
  true, 'la sesión de ajeno sigue activa');

-- Reutilización de nombres y usernames tras la baja.
INSERT INTO organizations (organization_id, name) VALUES
  ('a0000000-0000-0000-0000-000000000006', 'Soft R2');
SELECT lives_ok(
  $$INSERT INTO users (name, username, user_type, organization_id, group_id)
    VALUES ('cap nuevo', 'soft_cap', 'CAPITALIST',
            'a0000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-000000000006')$$,
  'se puede reutilizar el username de un usuario dado de baja');
SELECT lives_ok(
  $$INSERT INTO organizations (name) VALUES ('Soft R')$$,
  'se puede reutilizar el name de una org dada de baja');

-- Escenario 3: errores.
SELECT throws_ok(
  $$SELECT soft_delete_organization('a0000000-0000-0000-0000-000000000001')$$,
  'P0002', NULL, 'una org ya borrada levanta P0002');
SELECT throws_ok(
  $$SELECT soft_delete_organization(gen_random_uuid())$$,
  'P0002', NULL, 'una org inexistente levanta P0002');

-- Escenario 3b: borrar una raíz con un grupo todavía ACTIVO (cascada).
INSERT INTO organizations (organization_id, name, parent_organization_id) VALUES
  ('a0000000-0000-0000-0000-000000000007', 'Soft R3', NULL),
  ('a0000000-0000-0000-0000-000000000008', 'Soft G3', 'a0000000-0000-0000-0000-000000000007');
INSERT INTO users (user_id, name, username, user_type, organization_id, group_id, number, cashier_type, fee, fee_plus) VALUES
  ('b0000000-0000-0000-0000-000000000007', 'sup3', 'soft_sup3', 'SUPERADMIN',
   'a0000000-0000-0000-0000-000000000008', 'a0000000-0000-0000-0000-000000000008', NULL, NULL, NULL, NULL),
  ('b0000000-0000-0000-0000-000000000008', 'caj3', 'soft_caj3', 'CASHIER',
   'a0000000-0000-0000-0000-000000000007', 'a0000000-0000-0000-0000-000000000008', 9003, 'PC', 0, 0);
INSERT INTO sessions (session_id, user_id, organization_id, expires_at, refresh_token_hash) VALUES
  ('c0000000-0000-0000-0000-000000000007', 'b0000000-0000-0000-0000-000000000007', 'a0000000-0000-0000-0000-000000000008', now() + interval '1 day', 'soft-h-sup3'),
  ('c0000000-0000-0000-0000-000000000008', 'b0000000-0000-0000-0000-000000000008', 'a0000000-0000-0000-0000-000000000007', now() + interval '1 day', 'soft-h-caj3');

CREATE TEMP TABLE ret3 AS
  SELECT soft_delete_organization('a0000000-0000-0000-0000-000000000007') AS ids;

SELECT isnt(
  (SELECT deleted_at FROM organizations WHERE organization_id = 'a0000000-0000-0000-0000-000000000008'),
  NULL, 'cascada: el grupo activo G3 queda con deleted_at');
SELECT isnt(
  (SELECT deleted_at FROM users WHERE user_id = 'b0000000-0000-0000-0000-000000000007'),
  NULL, 'cascada: el superadmin de G3 queda dado de baja');
SELECT isnt(
  (SELECT deleted_at FROM users WHERE user_id = 'b0000000-0000-0000-0000-000000000008'),
  NULL, 'cascada: el cajero de R3 en G3 queda dado de baja');
SELECT is(
  (SELECT count(*)::int FROM sessions
    WHERE session_id IN ('c0000000-0000-0000-0000-000000000007',
                         'c0000000-0000-0000-0000-000000000008')
      AND is_active = false AND revoked_reason = 'organization_deleted'),
  2, 'cascada: las dos sesiones quedan revocadas');
SELECT is(
  (SELECT cardinality(ids) FROM ret3), 2, 'cascada: la RPC devolvió 2 session_id');

-- Escenario 4: permisos.
SELECT function_privs_are('public', 'soft_delete_organization', ARRAY['uuid'], 'anon', ARRAY[]::text[],
  'anon no puede ejecutarla');
SELECT function_privs_are('public', 'soft_delete_organization', ARRAY['uuid'], 'authenticated', ARRAY[]::text[],
  'authenticated no puede ejecutarla');
SELECT function_privs_are('public', 'soft_delete_organization', ARRAY['uuid'], 'service_role', ARRAY['EXECUTE'],
  'service_role puede ejecutarla');

SELECT * FROM finish();
ROLLBACK;
