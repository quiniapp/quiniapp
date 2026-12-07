import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@helper/errors';
import { USER_TYPE } from '@helper/types/user.type';
import { assertCanManageUser } from './user-permissions';

// AppError fija el prototipo en AppError.prototype, por eso instanceof ForbiddenError falla: se valida el código 403.
const isForbidden = (e: unknown) =>
  e instanceof AppError && e.statusCode === 403 && e.errorCode === 'FORBIDDEN';

const actor = (user_type: USER_TYPE, organization_id = 'org-a') => ({
  user_id: 'actor',
  user_type,
  organization_id,
});
const target = (user_type: USER_TYPE, organization_id = 'org-a') => ({
  user_id: 'target',
  user_type,
  organization_id,
});

test('OWNER puede gestionar a un CAPITALIST de otra org', () => {
  assert.doesNotThrow(() =>
    assertCanManageUser(actor(USER_TYPE.OWNER), target(USER_TYPE.CAPITALIST, 'org-z'), [])
  );
});

test('OWNER no puede gestionar a un CASHIER de otra org', () => {
  assert.throws(
    () => assertCanManageUser(actor(USER_TYPE.OWNER), target(USER_TYPE.CASHIER, 'org-z'), []),
    isForbidden
  );
});

test('CAPITALIST puede gestionar a un CASHIER de su red', () => {
  assert.doesNotThrow(() =>
    assertCanManageUser(actor(USER_TYPE.CAPITALIST), target(USER_TYPE.CASHIER, 'org-b'), [
      'org-a',
      'org-b',
    ])
  );
});

test('CAPITALIST no puede gestionar a un CASHIER fuera de su red', () => {
  assert.throws(
    () =>
      assertCanManageUser(actor(USER_TYPE.CAPITALIST), target(USER_TYPE.CASHIER, 'org-z'), [
        'org-a',
        'org-b',
      ]),
    isForbidden
  );
});

test('ADMIN puede gestionar a un CASHIER de su org', () => {
  assert.doesNotThrow(() =>
    assertCanManageUser(actor(USER_TYPE.ADMIN), target(USER_TYPE.CASHIER), [])
  );
});

test('ADMIN no puede gestionar a un SUPERADMIN de su org', () => {
  assert.throws(
    () => assertCanManageUser(actor(USER_TYPE.ADMIN), target(USER_TYPE.SUPERADMIN), []),
    isForbidden
  );
});

test('SUPERADMIN no puede gestionar a un ADMIN de otra org', () => {
  assert.throws(
    () => assertCanManageUser(actor(USER_TYPE.SUPERADMIN), target(USER_TYPE.ADMIN, 'org-z'), []),
    isForbidden
  );
});

test('CASHIER no puede gestionar a un CASHIER', () => {
  assert.throws(
    () => assertCanManageUser(actor(USER_TYPE.CASHIER), target(USER_TYPE.CASHIER), []),
    isForbidden
  );
});

test('nadie se gestiona a si mismo aunque los tipos lo permitan', () => {
  assert.throws(
    () =>
      assertCanManageUser(
        actor(USER_TYPE.OWNER),
        { user_id: 'actor', user_type: USER_TYPE.CAPITALIST, organization_id: 'org-a' },
        []
      ),
    isForbidden
  );
});
