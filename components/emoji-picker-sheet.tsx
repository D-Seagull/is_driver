import type { ComponentProps } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import EmojiPicker from 'rn-emoji-keyboard';

import { bottomBarPadding } from '@/lib/insets';

type Props = ComponentProps<typeof EmojiPicker>;

/**
 * rn-emoji-keyboard pads itself with react-native's SafeAreaView, which is a
 * plain View on Android. Since RN 0.88 a Modal draws edge-to-edge on Android,
 * so the picker's category bar slid under the system nav bar. This pads it
 * past the bar; iOS keeps the library's own SafeAreaView.
 */
export function EmojiPickerSheet({ styles, ...rest }: Props) {
  const insets = useSafeAreaInsets();
  if (Platform.OS !== 'android') return <EmojiPicker {...rest} styles={styles} />;
  return (
    <EmojiPicker
      {...rest}
      styles={{
        ...styles,
        container: { ...styles?.container, paddingBottom: bottomBarPadding(insets) },
      }}
    />
  );
}
