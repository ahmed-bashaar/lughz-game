declare module 'virtual:asset-versions' {
  /** Public file path (e.g. "art/ui-logo.webp") to a short hash of its contents. */
  const versions: Record<string, string>;
  export default versions;
}
