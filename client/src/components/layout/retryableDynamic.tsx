import { useState, type ComponentType } from "react";

// React.lazy は失敗表示も記憶する。表示中のインスタンスはそのままにし、
// 次のマウントだけ新しい dynamic コンポーネントで読み直す。
export function retryableDynamic<P extends object>(
  create: (onFailure: () => ComponentType<P>) => ComponentType<P>,
  Failure: ComponentType<P>,
) {
  function onFailure() {
    current = create(onFailure);
    return Failure;
  }

  let current = create(onFailure);
  return function RetryableDynamic(props: P) {
    const [Component] = useState(() => current);
    return <Component {...props} />;
  };
}
