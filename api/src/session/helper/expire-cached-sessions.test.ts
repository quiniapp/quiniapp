import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expireCachedSessions } from './expire-cached-sessions';
import { sessionCache } from 'api/src/session/cache/session.cache';
import { activityCache } from 'api/src/session/cache/session-activity.cache';

const entry = () => ({
  user_id: 'u1',
  organization_id: 'o1',
  expires_at: new Date(Date.now() + 60_000),
  created_at: new Date(),
});

test('limpia sesionCache y activityCache de los ids dados y no toca otros', () => {
  sessionCache.set('s1', entry());
  sessionCache.set('s2', entry());
  activityCache.mark('s1', new Date());

  expireCachedSessions(['s1']);

  assert.equal(sessionCache.get('s1'), undefined);
  assert.equal(activityCache.get('s1'), undefined);
  assert.notEqual(sessionCache.get('s2'), undefined);
  sessionCache.delete('s2');
});

test('no falla con lista vacía ni con ids desconocidos', () => {
  assert.doesNotThrow(() => expireCachedSessions([]));
  assert.doesNotThrow(() => expireCachedSessions(['nope']));
});
