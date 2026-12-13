import { Suspense } from "react";
import View from "../../../src/components/app/views/Applications";

export default function Page() {
  return (
    <Suspense>
      <View />
    </Suspense>
  );
}
