/**
 * 让 `{uri,name,type}` 形式的文件能随 FormData 上传。
 *
 * SDK 58 起全局 `fetch` 换成了 expo/fetch，它不认 React Native 的文件描述对象，
 * 上传会报 `Unsupported FormDataPart implementation`。它认带 `bytes()` 的对象，
 * 所以在 append 时补上这个方法。只改这一处，各业务的上传写法不用动。
 */
import { File } from 'expo-file-system';

type Descriptor = { uri: string; name?: string; type?: string; bytes?: () => Promise<Uint8Array> };

const isDescriptor = (value: unknown): value is Descriptor =>
  typeof value === 'object' && value !== null && typeof (value as Descriptor).uri === 'string' && !('bytes' in value);

type Appendable = { append: (name: string, value: unknown, ...rest: unknown[]) => void; __uploadParts?: true };

export function installUploadParts(
  prototype: Appendable = FormData.prototype as unknown as Appendable,
  read: (uri: string) => Promise<Uint8Array> = (uri) => new File(uri).bytes(),
): void {
  if (prototype.__uploadParts) return;
  const append = prototype.append;
  prototype.append = function (this: unknown, name: string, value: unknown, ...rest: unknown[]) {
    const part = isDescriptor(value) ? { ...value, bytes: () => read(value.uri) } : value;
    append.call(this, name, part, ...rest);
  };
  prototype.__uploadParts = true;
}
