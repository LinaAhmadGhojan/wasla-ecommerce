/* Server-side fetch helper (metadata / SEO). Falls back silently so pages still render client-side. */
const ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8030";

export async function serverGet<T = any>(path: string, revalidate = 60): Promise<T | null> {
  try {
    const res = await fetch(`${ORIGIN}/api${path}`, { next: { revalidate } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}
