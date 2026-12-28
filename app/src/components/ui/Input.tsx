/**
 * Input（C04）—— 单行文本字段（组件定义 §2.2 / §3.3.2）
 *
 * 解剖（§3.3.2）：标签外置（⛔ 不靠 placeholder 当标签）+ 输入底色 +
 * `border.subtle` + 前缀/后缀 + 清除 + **错误就近显示**。
 * ⛔ 整个框都要点得进去：真实的 `TextInput` 铺满框内（内边距长在它身上，不长在外壳上），
 * 框里不放看起来像预填字、却点不动的文字。
 *
 * ⛔ 键盘映射只有一处（`keyboardTypeFor`）：`email→email-address`、`number→numeric`、
 *    `tel→phone-pad`、`password` 走 `secureTextEntry`。
 * ⛔ 限额由**页面注入**（`maxLength`），⛔ 不写死在控件里（§3.2.2-③）。
 */

import * as React from 'react';
import {
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import X from 'lucide-react-native/icons/x';

import { FONT_FAMILY } from '@/design-system/typography';
import { useTheme } from '@/design-system/theme';
import type { BorderWidthKey } from '@/design-system/px';
import { Icon } from './Icon';
import { Pressable } from './Pressable';
import { Text } from './Text';

export type InputKind = 'text' | 'number' | 'email' | 'password' | 'tel';
export type InputAccessibilityCopy = { required: string; separator: string };

/** 唯一的键盘映射点（§3.3.2） */
export function keyboardTypeFor(
  kind: InputKind
): KeyboardTypeOptions | undefined {
  switch (kind) {
    case 'email':
      return 'email-address';
    case 'number':
      return 'numeric';
    case 'tel':
      return 'phone-pad';
    default:
      return 'default';
  }
}

/**
 * 输入框的可播报标签（§7.3 要求 `invalid` / `required` 可感知，且"**错误文本是 label 的一部分**"）。
 * ⚠️ RN 的 `AccessibilityState` **没有** `invalid` / `required` 这两个字段，
 *    所以这两件事只能通过 label 表达 —— 这就是本函数存在的理由（⛔ 不是可选的装饰）。
 */
export function inputAccessibilityLabel(
  label: string,
  options: { required?: boolean; errorText?: string; copy?: InputAccessibilityCopy } = {}
): string {
  const parts = [label];
  if (options.required) parts.push(options.copy?.required ?? '必填');
  if (options.errorText) parts.push(options.errorText);
  return parts.join(options.copy?.separator ?? '，');
}

export type InputProps = {
  value: string;
  onChangeText?: (next: string) => void;
  label: string;
  placeholder?: string;
  kind?: InputKind;
  autoCapitalize?: 'none' | 'sentences';
  /** 前缀 / 后缀（如货币符号、单位）；⛔ 不做成图标库依赖 */
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  /** 字段级错误文案（就近显示，§3.7） */
  errorText?: string;
  maxLength?: number;
  /** 有内容时显示清除按钮（图标为第 1 层 Lucide，逐图标子路径导入） */
  clearable?: boolean;
  /** 清除按钮的读屏标签（默认"清除"） */
  clearLabel?: string;
  required?: boolean;
  /** 局部语言页面可注入读屏词语；仍自动包含必填与错误，不改其他控件默认口径。 */
  accessibilityCopy?: InputAccessibilityCopy;
  disabled?: boolean;
  editable?: boolean;
  onBlur?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export function Input({
  value,
  onChangeText,
  label,
  placeholder,
  kind = 'text',
  autoCapitalize,
  prefix,
  suffix,
  errorText,
  maxLength,
  clearable = false,
  clearLabel = '清除',
  required = false,
  accessibilityCopy,
  disabled = false,
  editable = true,
  onBlur,
  style,
  testID,
}: InputProps): React.ReactElement {
  const theme = useTheme();
  const hasError = typeof errorText === 'string' && errorText.length > 0;
  const isEditable = editable && !disabled;

  const borderWidthKey: BorderWidthKey = hasError
    ? 'border_width_brutal'
    : 'border_width_hairline';
  const hasClear = clearable && isEditable && value.length > 0;
  const gutter = theme.space('space_3');

  return (
    <View style={[{ gap: theme.space('space_1') }, style]}>
      <Text role="label" colorToken={disabled ? 'text-disabled' : 'text-secondary'}>
        {required ? `${label} *` : label}
      </Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space('space_2'),
          paddingLeft: prefix ? gutter : 0,
          paddingRight: suffix || hasClear ? gutter : 0,
          minHeight: theme.touchTarget,
          backgroundColor: theme.color['bg-input'].value,
          borderRadius: theme.radius('radius_medium'),
          borderWidth: theme.borderWidth(borderWidthKey),
          borderColor: theme.color[hasError ? 'state-danger' : 'border-input'].value,
        }}
      >
        {prefix}
        <TextInput
          testID={testID}
          value={value}
          onChangeText={isEditable ? onChangeText : undefined}
          editable={isEditable}
          placeholder={placeholder}
          placeholderTextColor={theme.color['text-muted'].value}
          keyboardType={keyboardTypeFor(kind)}
          autoCapitalize={autoCapitalize ?? (kind === 'email' || kind === 'password' ? 'none' : undefined)}
          secureTextEntry={kind === 'password'}
          maxLength={maxLength}
          onBlur={onBlur}
          // 7.2：允许系统字号放大（⛔ 不关掉 Dynamic Type）
          allowFontScaling
          accessibilityLabel={inputAccessibilityLabel(label, {
            required,
            errorText: hasError ? errorText : undefined,
            copy: accessibilityCopy,
          })}
          accessibilityState={{ disabled }}
          style={{
            fontFamily: FONT_FAMILY,
            flex: 1,
            alignSelf: 'stretch',
            minWidth: 0,
            paddingLeft: prefix ? 0 : gutter,
            paddingRight: suffix || hasClear ? 0 : gutter,
            color:
              theme.color[isEditable ? 'text-primary' : 'text-disabled'].value,
          }}
        />
        {suffix}
        {hasClear ? (
          <Pressable
            onPress={() => onChangeText?.('')}
            accessibilityLabel={clearLabel}
            testID={testID ? `${testID}-clear` : undefined}
          >
            <Icon source={X} size="body" tint="secondary" />
          </Pressable>
        ) : null}
      </View>
      {hasError ? (
        <Text role="caption" colorToken="text-danger">
          {errorText}
        </Text>
      ) : null}
    </View>
  );
}
