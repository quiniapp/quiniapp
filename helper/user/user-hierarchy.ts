import { USER_TYPE } from '../types/user.type';

// Niveles de la jerarquía de usuarios. Menor número = más poder.
export const USER_HIERARCHY: Record<USER_TYPE, number> = {
  [USER_TYPE.OWNER]: 0,
  [USER_TYPE.CAPITALIST]: 1,
  [USER_TYPE.SUPERADMIN]: 2,
  [USER_TYPE.ADMIN]: 3,
  [USER_TYPE.CASHIER]: 4,
};

/** `true` solo si el actor tiene un nivel estrictamente superior al del objetivo. */
export const canManageUserType = (actorType: USER_TYPE, targetType: USER_TYPE): boolean =>
  USER_HIERARCHY[actorType] < USER_HIERARCHY[targetType];
