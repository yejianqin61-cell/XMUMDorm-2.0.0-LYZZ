/** 私信顶部的商品条：封面和价格取不到时只显示标题。 */
import * as React from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import ChevronRight from 'lucide-react-native/icons/chevron-right';

import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { getUploadUrl } from '../../../../shared/api/config';
import { getMarketplaceItemDetail } from '../../../../shared/api/marketplace';

type Item = { price: number; cover: string | null };

export function ChatItemStrip({ itemId, title }: { itemId: number; title: string }): React.ReactElement {
  const theme = useTheme();
  const [item, setItem] = React.useState<Item | null>(null);

  React.useEffect(() => {
    let alive = true;
    setItem(null);
    if (itemId > 0) {
      void (async () => {
        try {
          const raw = (await getMarketplaceItemDetail(itemId)) as { price?: unknown; images?: { url?: unknown }[] } | null;
          const url = raw?.images?.[0]?.url;
          if (alive && typeof raw?.price === 'number') setItem({ price: raw.price, cover: typeof url === 'string' ? getUploadUrl(url) : null });
        } catch { /* 商品下架或取不到：只留标题 */ }
      })();
    }
    return () => { alive = false; };
  }, [itemId]);

  return (
    <View style={{ paddingHorizontal: theme.space('space_4'), paddingBottom: theme.space('space_2') }}>
      <Card testID="chat-item" variant="interactive" padding="space_3" accessibilityLabel={title}
        onPress={itemId > 0 ? () => router.push(`/market/${itemId}` as never) : undefined}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
          {item?.cover ? <Image source={{ uri: item.cover }} contentFit="cover" accessible={false}
            style={{ width: theme.space('space_12'), height: theme.space('space_12'), borderRadius: theme.radius('radius_medium') }} /> : null}
          <View style={{ flex: 1 }}>
            <Text role="caption" colorToken="text-secondary" numberOfLines={1}>{title}</Text>
            {item ? <Text role="label" emphasis="strong" colorToken="text-brand">{`RM ${item.price.toFixed(2)}`}</Text> : null}
          </View>
          <Icon source={ChevronRight} size="body" tint="secondary" />
        </View>
      </Card>
    </View>
  );
}
