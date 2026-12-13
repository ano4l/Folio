import { Suspense } from "react";
import View from "../../../src/components/app/views/Listen";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <View />
    </Suspense>
  );
}
