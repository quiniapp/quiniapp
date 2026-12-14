import { IOrganizationEntityBack } from '@helper/types/organization.type';
import { supabase } from '@database/db.connection';
import dayjs from 'dayjs';
import { DEFAULT_ORG_ID } from 'envs';
import { AppError, ForbiddenError } from '@helper/errors';
import { userCache } from '../../session/cache/user.cache';

export class OrganizationRepository {
  async getById(id: string): Promise<IOrganizationEntityBack> {
    if (id === DEFAULT_ORG_ID) {
      throw new Error('No se puede consultar la organización por defecto');
    }

    const { data, error } = await supabase
      .from('organizations')
      .select('*')
      .eq('organization_id', id)
      .is('deleted_at', null)
      .single();

    if (error) throw new Error(error.details);
    return data;
  }

  async getAll(): Promise<IOrganizationEntityBack[]> {
    const { data, error } = await supabase
      .from('organizations')
      .select('organization_id, name, parent_organization_id, created_at, edited_at, deleted_at')
      .not('organization_id', 'eq', DEFAULT_ORG_ID)
      .is('parent_organization_id', null)
      .is('deleted_at', null)
      .order('created_at', { ascending: true });

    if (error) throw new Error(error.details || error.message);
    return data ?? [];
  }

  /**
   * Get direct children of an organization (sub-organizations/groups)
   */
  async getChildren(parentOrgId: string): Promise<IOrganizationEntityBack[]> {
    const { data, error } = await supabase
      .from('organizations')
      .select('*')
      .eq('parent_organization_id', parentOrgId)
      .is('deleted_at', null)
      .order('created_at', { ascending: true });

    if (error) throw new Error(error.details);
    return data || [];
  }

  /**
   * Get all descendant organization IDs (recursive)
   */
  async getDescendants(orgId: string): Promise<string[]> {
    const { data, error } = await supabase.rpc('get_organization_descendants', {
      p_org_id: orgId,
    });

    if (error) throw new Error(error.message);
    return data?.map((d: { organization_id: string }) => d.organization_id) || [orgId];
  }

  async create(payload: { name: string }): Promise<IOrganizationEntityBack> {
    const { data, error } = await supabase
      .from('organizations')
      .insert({ name: payload.name })
      .select()
      .single();

    if (error) throw new Error(error.details);
    return data;
  }

  /**
   * Create a sub-organization (group) under a parent organization
   */
  async createSubOrganization(payload: {
    name: string;
    parent_organization_id: string;
  }): Promise<IOrganizationEntityBack> {
    const { data, error } = await supabase
      .from('organizations')
      .insert({
        name: payload.name,
        parent_organization_id: payload.parent_organization_id,
      })
      .select()
      .single();

    if (error) throw new Error(error.details);
    return data;
  }

  /**
   * Inherit configuration from parent organization to new sub-organization
   * Copies lotteries, schedules, and schedule_lotteries
   */
  async inheritConfiguration(parentOrgId: string, newOrgId: string): Promise<void> {
    const { error } = await supabase.rpc('inherit_organization_config', {
      p_parent_org_id: parentOrgId,
      p_new_org_id: newOrgId,
    });

    if (error) throw new Error(error.message);
  }

  async update(id: string, payload: Partial<{ name: string }>): Promise<IOrganizationEntityBack> {
    if (id === DEFAULT_ORG_ID) {
      throw new Error('No se puede actualizar la organización por defecto');
    }

    const timestamp = dayjs().toISOString();
    const { data, error } = await supabase
      .from('organizations')
      .update({ ...payload, edited_at: timestamp })
      .eq('organization_id', id)
      .select()
      .single();

    if (error) throw new Error(error.details);
    return data;
  }

  async delete(id: string): Promise<void> {
    if (id === DEFAULT_ORG_ID) {
      throw new Error('No se puede eliminar la organización por defecto');
    }

    const { error } = await supabase.rpc('hard_delete_organization', {
      p_org_id: id,
    });
    // Borra a los usuarios de la organización y de sus grupos: no se sabe cuáles estaban en cache.
    userCache.clear();

    if (error) throw error;
  }

  /**
   * Baja lógica de la organización, sus grupos y sus usuarios.
   * Devuelve los session_id revocados, para cortarlos en memoria.
   */
  async softDelete(id: string): Promise<string[]> {
    if (id === DEFAULT_ORG_ID) {
      throw new ForbiddenError('No se puede eliminar la organización por defecto');
    }

    const { data, error } = await supabase.rpc('soft_delete_organization', {
      p_org_id: id,
    });
    // Da de baja a los usuarios de la organización y de sus grupos.
    userCache.clear();

    if (error) {
      if (error.code === 'P0002') {
        throw new AppError('Organización no encontrada', 404, 'NOT_FOUND', true);
      }
      throw new Error(error.message);
    }

    return (data as string[] | null) ?? [];
  }
}
