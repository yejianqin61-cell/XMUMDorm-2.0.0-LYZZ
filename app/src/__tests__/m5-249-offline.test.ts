import AsyncStorage from '@react-native-async-storage/async-storage';

import { offlineRead } from '@/shared/offline';
import { clearNamespace } from '@/shared/storage';

beforeEach(() => AsyncStorage.clear());

it('断网给上一次的结果；没权限照常报错；登出后缓存清掉', async () => {
  await expect(offlineRead('todos', async () => [1])).resolves.toEqual([1]);
  await expect(offlineRead('todos', async () => { throw new TypeError('Network request failed'); })).resolves.toEqual([1]);
  await expect(offlineRead('todos', async () => { throw Object.assign(new Error('x'), { status: 403 }); })).rejects.toMatchObject({ status: 403 });
  await clearNamespace();
  await expect(offlineRead('todos', async () => { throw Object.assign(new Error('x'), { status: 502 }); })).rejects.toMatchObject({ status: 502 });
});
