import { test } from 'node:test';
import assert from 'node:assert/strict';
import { USER_TYPE } from '@helper/types/user.type';
import type { ICurrentAccountEntityFront } from '@helper/types/current_account.type';
import { CurrentAccountController } from './current-account.controller';

const SCOPE = {
  user_type: USER_TYPE.OWNER,
  user_id: '11111111-1111-4111-8111-111111111111',
  organization_id: '44444444-4444-4444-8444-444444444444',
  group_user_ids: ['22222222-2222-4222-8222-222222222222'],
};

const ROW = { user_id: SCOPE.group_user_ids[0], date: '2026-12-10' } as ICurrentAccountEntityFront;

test('date=latest: pide las cuentas de la última fecha con el mismo alcance', async () => {
  const controller = new CurrentAccountController();
  const calls: unknown[] = [];
  controller.getLatestCurrentAccountDateHandler = async () => '2026-12-10';
  controller.getAllCurrentAccountNetworkHandler = async (props) => {
    calls.push(props);
    return [ROW];
  };

  const result = await controller.getLatestCurrentAccountsHandler(SCOPE);

  assert.deepEqual(result, { date: '2026-12-10', currentAccount: [ROW] });
  assert.deepEqual(calls, [{ ...SCOPE, date: '2026-12-10' }]);
});

test('date=latest sin cuentas corrientes: fecha null y sin buscar cuentas', async () => {
  const controller = new CurrentAccountController();
  let listed = false;
  controller.getLatestCurrentAccountDateHandler = async () => null;
  controller.getAllCurrentAccountNetworkHandler = async () => {
    listed = true;
    return [];
  };

  const result = await controller.getLatestCurrentAccountsHandler(SCOPE);

  assert.deepEqual(result, { date: null, currentAccount: [] });
  assert.equal(listed, false);
});
