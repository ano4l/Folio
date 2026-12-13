import type { ReactNode } from "react";
import AppRoot from "../../src/components/app/AppRoot";
import "./app.css";

export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppRoot>{children}</AppRoot>;
}
