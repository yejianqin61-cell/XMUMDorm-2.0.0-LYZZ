import { installUploadParts } from '@/shared/uploadParts';

it('文件描述对象补上 bytes()，字符串原样追加', async () => {
  const added: unknown[] = [];
  const prototype = { append(_name: string, value: unknown) { added.push(value); } };
  const read = jest.fn(async () => new Uint8Array([1, 2]));
  installUploadParts(prototype, read);
  installUploadParts(prototype, read);
  prototype.append('proof', { uri: 'file:///a.png', name: 'a.png', type: 'image/png' });
  prototype.append('title', 'x');
  const file = added[0] as { name: string; type: string; bytes: () => Promise<Uint8Array> };
  expect(file).toMatchObject({ name: 'a.png', type: 'image/png' });
  await expect(file.bytes()).resolves.toEqual(new Uint8Array([1, 2]));
  expect(read).toHaveBeenCalledWith('file:///a.png');
  expect(added[1]).toBe('x');
});
