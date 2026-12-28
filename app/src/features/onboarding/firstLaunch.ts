/**
 * 首次启动引导「看过没有」（issue 162）。
 * ⚠️ 不走 `xmumdorm:` 命名空间：登出会整段清掉那个命名空间，引导就会再出现一次。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const ONBOARDING_KEY = 'xmum:onboarding:v1';

/** 第一次调用返回 true 并记下；读写失败按“看过了”处理，⛔ 不反复打扰 */
export async function claimFirstLaunch(): Promise<boolean> {
  try {
    if (await AsyncStorage.getItem(ONBOARDING_KEY)) return false;
    await AsyncStorage.setItem(ONBOARDING_KEY, '1');
    return true;
  } catch {
    return false;
  }
}
