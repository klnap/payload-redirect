export type Redirect = { from: string; to: string; statusCode: string; enabled: boolean };
export async function redirectForPath(path: string): Promise<Redirect | undefined> {
  const origin = process.env.REDIRECT_PAYLOAD_URL;
  if (!origin) throw new Error("Set REDIRECT_PAYLOAD_URL");
  const query = new URLSearchParams({
    "where[from][equals]": path,
    "where[enabled][equals]": "true",
    limit: "1",
    depth: "0",
  });
  const response = await fetch(new URL(`/api/redirects?${query}`, origin), { cache: "no-store" });
  if (!response.ok) throw new Error(`Payload redirect lookup failed (${response.status})`);
  const result = (await response.json()) as { docs: Redirect[] };
  return result.docs[0];
}
