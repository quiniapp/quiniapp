import { useSearchParams } from 'react-router-dom';
import { USER_TYPE } from '@helper/types/user.type';
import { useAuth } from '@/contexts/AuthContext';

type Scope = { role?: string | null; organizationId?: string | null; groupId?: string | null };

/** Un ADMIN de un grupo (no de la organización raíz) solo ve su grupo. */
export const isAdminWithGroup = ({ role, organizationId, groupId }: Scope): boolean =>
  role === USER_TYPE.ADMIN && !!groupId && groupId !== organizationId;

/**
 * Grupo de la Cta Cte: el del ADMIN de grupo, o el de `?group_id=` para el resto. Se deriva
 * en el render en lugar de escribirlo en la URL con un efecto, que pedía las cuentas dos
 * veces (sin grupo y con grupo).
 */
export const scopedGroupId = (urlGroupId: string | null, scope: Scope): string | null =>
  isAdminWithGroup(scope) ? scope.groupId! : urlGroupId;

export function useCurrentAccountGroupId(): string | null {
  const [searchParams] = useSearchParams();
  const { role, organizationId, groupId } = useAuth();
  return scopedGroupId(searchParams.get('group_id'), { role, organizationId, groupId });
}
