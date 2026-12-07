import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@helper/errors';
import { USER_TYPE } from '@helper/types/user.type';
import { updateUserSchema } from '@helper/schemas/user.schema';
import { assertCanAssignUserType } from './user-permissions';

// AppError fija el prototipo en AppError.prototype, por eso instanceof ForbiddenError falla: se valida el código 403.
const isForbidden = (e: unknown) =>
  e instanceof AppError && e.statusCode === 403 && e.errorCode === 'FORBIDDEN';

test('updateUserSchema descarta las claves que no están en la lista blanca', () => {
  const result = updateUserSchema.parse({
    name: 'A',
    password_hash: 'x',
    organization_id: 'y',
    disabled: true,
    locked_until: 'z',
    user_id: 'u',
  });
  assert.deepEqual(result, { name: 'A' });
});

test('updateUserSchema acepta un objeto vacío', () => {
  assert.deepEqual(updateUserSchema.parse({}), {});
});

test('updateUserSchema rechaza un user_type inválido', () => {
  assert.throws(() => updateUserSchema.parse({ user_type: 'NOPE' }));
});

test('assertCanAssignUserType: un ADMIN no puede asignar CAPITALIST', () => {
  assert.throws(() => assertCanAssignUserType(USER_TYPE.ADMIN, USER_TYPE.CAPITALIST), isForbidden);
});

test('assertCanAssignUserType: un ADMIN puede asignar CASHIER', () => {
  assert.doesNotThrow(() => assertCanAssignUserType(USER_TYPE.ADMIN, USER_TYPE.CASHIER));
});
