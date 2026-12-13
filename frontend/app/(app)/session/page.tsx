import { Suspense } from "react";
import View from "../../../src/components/app/views/Session";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <View />
    </Suspense>
  );
}
