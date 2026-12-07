import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isUserNotFoundError } from './user-not-found';

test('PGRST116 y 22P02 son "usuario no encontrado"', () => {
  assert.equal(isUserNotFoundError(Object.assign(new Error('x'), { code: 'PGRST116' })), true);
  assert.equal(isUserNotFoundError(Object.assign(new Error('x'), { code: '22P02' })), true);
});

test('otros errores no se mapean', () => {
  assert.equal(isUserNotFoundError(Object.assign(new Error('x'), { code: '08006' })), false);
  assert.equal(isUserNotFoundError(new Error('x')), false);
  assert.equal(isUserNotFoundError(null), false);
  assert.equal(isUserNotFoundError('PGRST116'), false);
});
