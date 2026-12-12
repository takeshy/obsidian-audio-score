declare module "*.bin" {
  const bytes: Uint8Array;
  export default bytes;
}

declare module "*.png" {
  const dataUrl: string;
  export default dataUrl;
}
