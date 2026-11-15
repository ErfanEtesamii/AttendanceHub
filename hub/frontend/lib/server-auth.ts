import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const backendUrl = process.env.BACKEND_INTERNAL_URL ?? "http://localhost:8000";

export async function requireUser(callbackPath: string): Promise<{ access: string; id: string; name: string }> {
  const cookieStore = await cookies();
  const access = cookieStore.get("ah_access")?.value;
  const recovery = Boolean(cookieStore.get("ah_session_hint")?.value);
  const destination = recovery ? "/refresh-session" : "/login";
  if (!access) redirect(`${destination}?callbackUrl=${encodeURIComponent(callbackPath)}`);

  const response = await fetch(`${backendUrl}/api/v1/auth/me`, {
    headers: { cookie: `ah_access=${access}` },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!response?.ok) redirect(`${destination}?callbackUrl=${encodeURIComponent(callbackPath)}`);
  return { access, ...(await response.json()) };
}

export async function serverApiGet(path: string, access: string): Promise<Response | null> {
  return fetch(`${backendUrl}/api/v1${path}`, {
    headers: { cookie: `ah_access=${access}` },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
}
