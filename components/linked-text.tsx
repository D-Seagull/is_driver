import * as WebBrowser from 'expo-web-browser';
import { useMemo, type ReactNode } from 'react';
import { Linking, Text, type StyleProp, type TextStyle } from 'react-native';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { linkify } from '@/lib/linkify';

// Same file in is-driver and is-manager — keep in sync.

interface Props {
  text: string;
  style?: StyleProp<TextStyle>;
  /** Text sits on the coloured (own) bubble — links are drawn in the bubble's foreground colour. */
  onPrimary?: boolean;
  /**
   * Long press on a link. A nested <Text onPress> swallows the touch, so the
   * message's own long-press (actions sheet) must be forwarded here.
   */
  onLongPress?: () => void;
  numberOfLines?: number;
  /** Rendered before the text (e.g. a bold broadcast subject). */
  lead?: ReactNode;
}

export async function openLink(href: string): Promise<void> {
  try {
    if (/^https?:\/\//i.test(href)) {
      await WebBrowser.openBrowserAsync(href);
    } else if (/^mailto:/i.test(href)) {
      await Linking.openURL(href);
    }
  } catch {
    // No in-app browser available — hand over to the system.
    try {
      await Linking.openURL(href);
    } catch {
      /* nothing can open it */
    }
  }
}

/** Message text with tappable http(s)/www/domain/e-mail links. */
export function LinkedText({ text, style, onPrimary = false, onLongPress, numberOfLines, lead }: Props) {
  const scheme = useColorScheme();
  const c = Colors[scheme];
  const segments = useMemo(() => linkify(text), [text]);
  const linkColor = onPrimary ? c.primaryForeground : c.primary;
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {lead}
      {segments.map((seg, i) =>
        seg.type === 'text' ? (
          seg.text
        ) : (
          <Text
            key={i}
            style={{ color: linkColor, textDecorationLine: 'underline' }}
            onPress={() => void openLink(seg.href)}
            onLongPress={onLongPress}
            suppressHighlighting
          >
            {seg.text}
          </Text>
        ),
      )}
    </Text>
  );
}
