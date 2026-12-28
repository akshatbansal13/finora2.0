declare module "react-simple-maps" {
  import type { ComponentType, ReactNode } from "react";

  type Shape = { rsmKey: string; [key: string]: unknown };
  // The package ships no types. Only what the landing page uses is described here.
  export const ComposableMap: ComponentType<Record<string, unknown> & { children?: ReactNode }>;
  export const Geographies: ComponentType<{ geography: string; children: (data: { geographies: Shape[] }) => ReactNode }>;
  export const Geography: ComponentType<Record<string, unknown> & { geography: Shape }>;
  export const Marker: ComponentType<Record<string, unknown> & { children?: ReactNode }>;
}
