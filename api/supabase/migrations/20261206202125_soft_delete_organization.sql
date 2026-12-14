-- Baja lógica de organizaciones.
-- Por qué: hard_delete_organization borra en cascada y pasa los 8 s de
-- statement_timeout de PostgREST (rol authenticator) en prod: las FK SET NULL
-- de bets y bets_archive escanean tablas enormes porque sus índices por
-- user_id/schedule_id son parciales. La baja lógica imita a Polla: marca
-- deleted_at en la org (y sus sub-organizaciones) y en sus usuarios, y revoca
-- sus sesiones, sin tocar bets, bets_archive, tickets ni tickets_archive.
-- Convención "sin grupo": group_id = organization_id.
DROP FUNCTION IF EXISTS public.soft_delete_organization(uuid);

CREATE OR REPLACE FUNCTION public.soft_delete_organization(p_org_id uuid)
RETURNS uuid[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_scope uuid[];
  v_sessions uuid[];
BEGIN
  -- La org y sus descendientes activos (la función excluye las ya borradas).
  v_scope := ARRAY(SELECT organization_id FROM get_organization_descendants(p_org_id));

  IF cardinality(v_scope) = 0 THEN
    RAISE EXCEPTION 'Organización no encontrada' USING ERRCODE = 'P0002';
  END IF;

  -- Miembros de otro alcance que estaban en un grupo que se borra: vuelven a "sin grupo".
  UPDATE users
     SET group_id = organization_id,
         edited_at = now()
   WHERE group_id = ANY (v_scope)
     AND NOT (organization_id = ANY (v_scope))
     AND deleted_at IS NULL;

  -- Sesiones de los usuarios que se dan de baja.
  WITH revoked AS (
    UPDATE sessions
       SET is_active = false,
           revoked_at = now(),
           revoked_reason = 'organization_deleted'
     WHERE is_active
       AND user_id IN (
         SELECT user_id FROM users
          WHERE organization_id = ANY (v_scope)
            AND deleted_at IS NULL
       )
    RETURNING session_id
  )
  SELECT array_agg(session_id) INTO v_sessions FROM revoked;

  UPDATE users
     SET deleted_at = now(),
         edited_at = now()
   WHERE organization_id = ANY (v_scope)
     AND deleted_at IS NULL;

  UPDATE organizations
     SET deleted_at = now(),
         edited_at = now()
   WHERE organization_id = ANY (v_scope);

  RETURN coalesce(v_sessions, '{}');
END;
$$;

REVOKE ALL ON FUNCTION public.soft_delete_organization(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.soft_delete_organization(uuid) TO service_role;
