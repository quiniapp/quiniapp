import { describe, expect, it } from 'vitest';
import { canManageUserType } from '@helper/user/user-hierarchy';
import { USER_TYPE } from '@helper/types/user.type';

describe('Jerarquía de usuarios: canManageUserType', () => {
  it('OWNER gestiona a CAPITALIST', () => {
    expect(canManageUserType(USER_TYPE.OWNER, USER_TYPE.CAPITALIST)).toBe(true);
  });
  it('ADMIN gestiona a CASHIER', () => {
    expect(canManageUserType(USER_TYPE.ADMIN, USER_TYPE.CASHIER)).toBe(true);
  });
  it('ADMIN no gestiona a SUPERADMIN', () => {
    expect(canManageUserType(USER_TYPE.ADMIN, USER_TYPE.SUPERADMIN)).toBe(false);
  });
  it('ADMIN no gestiona a otro ADMIN', () => {
    expect(canManageUserType(USER_TYPE.ADMIN, USER_TYPE.ADMIN)).toBe(false);
  });
  it('CASHIER no gestiona a otro CASHIER', () => {
    expect(canManageUserType(USER_TYPE.CASHIER, USER_TYPE.CASHIER)).toBe(false);
  });
  it('SUPERADMIN no gestiona a CAPITALIST', () => {
    expect(canManageUserType(USER_TYPE.SUPERADMIN, USER_TYPE.CAPITALIST)).toBe(false);
  });
});
