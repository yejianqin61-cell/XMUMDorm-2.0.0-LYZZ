/**
 * AlertDialog（O03）iOS 版：系统弹窗（iOS 26 起是液态玻璃）。
 * 系统弹窗点完就关，所以调用方必须在回调里把 `visible` 置回 false（现有调用方都是这样）。
 */
import * as React from 'react';
import { Alert } from 'react-native';

import { useTheme } from '@/design-system/theme';
import type { AlertDialogProps, AlertDialogVariant } from './AlertDialog';

export type { AlertDialogProps, AlertDialogVariant };

export function isConfirmationSatisfied(required: string | undefined, typed: string): boolean {
  if (required === undefined || required === '') return true;
  return typed.trim() === required.trim();
}

export function AlertDialog(props: AlertDialogProps): null {
  const { scheme } = useTheme();
  const latest = React.useRef({ props, scheme });
  React.useEffect(() => { latest.current = { props, scheme }; });

  React.useEffect(() => {
    if (!props.visible) return;
    const show = (): void => {
      const { title, body, confirmLabel, cancelLabel, variant, requireTypedConfirmation: required, confirmationLabel } = latest.current.props;
      const options = { userInterfaceStyle: latest.current.scheme, cancelable: false } as const;
      const confirmStyle = variant === 'danger' ? 'destructive' : 'default';
      const cancel = { text: cancelLabel, style: 'cancel', onPress: () => latest.current.props.onCancel() } as const;
      if (required) {
        Alert.prompt(title, [body, confirmationLabel ?? required].filter(Boolean).join('\n'), [cancel, {
          text: confirmLabel,
          style: confirmStyle,
          // 没输对就再问一次，不放行
          onPress: (typed?: string) => { if (isConfirmationSatisfied(required, typed ?? '')) latest.current.props.onConfirm(); else show(); },
        }], 'plain-text', '', 'default', options);
        return;
      }
      Alert.alert(title, body, [cancel, { text: confirmLabel, style: confirmStyle, onPress: () => latest.current.props.onConfirm() }], options);
    };
    show();
  }, [props.visible]);

  return null;
}
