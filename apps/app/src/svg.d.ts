/** The bundler turns a drawing into the image source expo-image reads. */
declare module "*.svg" {
  const source: number | string;
  export default source;
}
