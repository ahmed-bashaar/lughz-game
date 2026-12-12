import versions from 'virtual:asset-versions';

/** URL of a file under public/, versioned by its contents so an updated file is never served stale. */
export const asset = (path: string) => `${import.meta.env.BASE_URL}${path}${versions[path] ? `?v=${versions[path]}` : ''}`;
