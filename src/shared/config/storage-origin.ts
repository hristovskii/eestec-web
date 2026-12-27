// What the browser and next/image may load from the live database's file storage (next.config.ts).

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/** Nothing without a SUPABASE_URL: on mock data every file comes from the site itself. */
export function storageAccess(supabaseUrl: string | undefined) {
  if (!supabaseUrl?.trim()) return { cspSource: null, imagePatterns: [], isLocal: false };
  const { origin, hostname } = new URL(supabaseUrl);
  return {
    /** Photos shown as they are, and the Media library's uploads (the browser sends the file there itself). */
    cspSource: `${origin}/storage/v1/`,
    /** Only public files go through the image optimizer. */
    imagePatterns: [new URL(`${origin}/storage/v1/object/public/**`)],
    /** A developer's own stack: next/image refuses local addresses unless told otherwise. */
    isLocal: LOCAL_HOSTS.includes(hostname),
  };
}
