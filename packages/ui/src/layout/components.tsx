import { View, type ViewProps } from "react-native";

/** Stubs: the layout components come next. */
export function PageColumn(props: ViewProps & { width?: "content" | "text" }) {
  return <View {...props} />;
}
export function Columns(props: ViewProps & { from?: "medium" | "wide" }) {
  return <View {...props} />;
}
export function Column(props: ViewProps & { sticky?: boolean }) {
  return <View {...props} />;
}
export function FitColumn(props: ViewProps & { ratio: number }) {
  return <View {...props} />;
}
export function WrapGrid(props: ViewProps) {
  return <View {...props} />;
}
export function WrapStrip(props: ViewProps) {
  return <View {...props} />;
}
