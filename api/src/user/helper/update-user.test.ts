import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@helper/errors';
import { USER_TYPE } from '@helper/types/user.type';
import { updateUserSchema } from '@helper/schemas/user.schema';
import { assertCanAssignUserType, assertGroupUnchanged } from './user-permissions';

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

test('updateUserSchema normaliza phone: string de dígitos a número', () => {
  assert.deepEqual(updateUserSchema.parse({ phone: '1155667788' }), { phone: 1155667788 });
});

test("updateUserSchema normaliza phone: '' a null", () => {
  assert.deepEqual(updateUserSchema.parse({ phone: '' }), { phone: null });
});

test('updateUserSchema acepta phone numérico y null', () => {
  assert.deepEqual(updateUserSchema.parse({ phone: 1155667788 }), { phone: 1155667788 });
  assert.deepEqual(updateUserSchema.parse({ phone: null }), { phone: null });
});

test('updateUserSchema rechaza phone con letras o símbolos', () => {
  assert.throws(() => updateUserSchema.parse({ phone: 'abc' }));
  assert.throws(() => updateUserSchema.parse({ phone: '11-5566' }));
});

test('updateUserSchema deja phone ausente si no viene', () => {
  const result = updateUserSchema.parse({ name: 'A' });
  assert.equal('phone' in result, false);
});

test('updateUserSchema trata username null como ausente', () => {
  const result = updateUserSchema.parse({ username: null });
  assert.equal('username' in result, false);
});

test("updateUserSchema rechaza username ''", () => {
  assert.throws(() => updateUserSchema.parse({ username: '' }));
});

test('updateUserSchema acepta el payload completo de un cajero STREET como lo manda la web', () => {
  const result = updateUserSchema.parse({
    user_id: 'u',
    number: 5,
    phone: '1155667788',
    name: 'Cajero',
    user_type: 'CASHIER',
    cashier_type: 'STREET',
    fee: 10,
    fee_plus: 2,
    username: null,
    group_id: '8f14e45f-ceea-4f6a-9d38-1c9b5a3e2f10',
    last_name: 'Perez',
    address: 'Calle 1',
    disabled: false,
  });
  assert.equal('user_id' in result, false);
  assert.equal('disabled' in result, false);
  assert.equal('username' in result, false);
  assert.equal(result.phone, 1155667788);
  assert.equal(result.cashier_type, 'STREET');
});

test('assertGroupUnchanged: undefined o igual al actual no tira', () => {
  assert.doesNotThrow(() => assertGroupUnchanged(undefined, 'g1'));
  assert.doesNotThrow(() => assertGroupUnchanged('g1', 'g1'));
  assert.doesNotThrow(() => assertGroupUnchanged(null, null));
});

test('assertGroupUnchanged: un grupo distinto tira 403', () => {
  assert.throws(() => assertGroupUnchanged('g2', 'g1'), isForbidden);
  assert.throws(() => assertGroupUnchanged(null, 'g1'), isForbidden);
  assert.throws(() => assertGroupUnchanged('g1', null), isForbidden);
});
