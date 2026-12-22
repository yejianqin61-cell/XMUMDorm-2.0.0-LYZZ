/** 当前用户 id：只用来在自己的内容上藏掉「屏蔽」。拿不到时返回 null，服务端仍会拒绝屏蔽自己。 */
import * as React from 'react';
import { getMe } from '../../../../shared/api/users';

export function useViewerId(signedIn: boolean): number | null {
  const [id, setId] = React.useState<number | null>(null);
  React.useEffect(() => {
    let alive = true;
    setId(null);
    if (signedIn) {
      void Promise.resolve(getMe())
        .then((me) => {
          const value = Number((me as { id?: number } | null)?.id);
          if (alive && value > 0) setId(value);
        })
        .catch(() => undefined);
    }
    return () => {
      alive = false;
    };
  }, [signedIn]);
  return id;
}
