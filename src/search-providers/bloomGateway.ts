import axios from "axios";

// Bloom's API gateway, which holds Bloom-owned keys for online image sources so that users need
// none of their own. Each source is a service under the base URL ({base}/pixabay). A host can
// point the gallery at another copy (Bloom uses this for staging).
export const kDefaultGatewayBaseUrl = "https://api.bloomlibrary.org/v1/gateway";

// The request header that carries the user's Bloom Library (Parse) session token to the gateway,
// which uses it to check that the caller is logged in. The gateway worker (bloom-api-router, in
// bloom-core-supabase) reads the same name, and allows it in its CORS preflight.
export const kBloomSessionTokenHeader = "X-Bloom-Session-Token";

// The gateway as the gallery's sources use it: where it is, and who is calling.
export interface IBloomGateway {
  baseUrl: string;
  // The user's Bloom Library session token as it is now, or undefined when they are not logged
  // in. Asked for at each request, because the user can log in while the gallery is open.
  getSessionToken: () => string | undefined;
}

// The production gateway, with no user logged in.
export const kDefaultGateway: IBloomGateway = {
  baseUrl: kDefaultGatewayBaseUrl,
  getSessionToken: () => undefined,
};

// Why the gateway refused to serve the user: "needsLogin" when they are not logged in to Bloom
// Library or their login has expired (401), "blocked" when their account may not use Bloom's
// keys (403).
export type GatewayRefusal = "needsLogin" | "blocked";

// Why the gateway refused a failed request, or undefined when the failure is not a refusal. This
// goes by the HTTP status alone: the error codes that come with these answers are not settled.
export function gatewayRefusal(error: unknown): GatewayRefusal | undefined {
  if (!axios.isAxiosError(error)) return undefined;
  if (error.response?.status === 401) return "needsLogin";
  if (error.response?.status === 403) return "blocked";
  return undefined;
}

// A request to one of the gateway's services, which passes the service's own JSON back
// unchanged. Its headers carry the session token when the user is logged in to Bloom Library.
// Only gateway requests carry it: the token must never go to a source that is called directly
// with the user's own key.
export function gatewayRequest(
  gateway: IBloomGateway,
  service: string,
  params: Record<string, string>
): { url: string; headers: Record<string, string> } {
  const token = gateway.getSessionToken();
  return {
    url: `${gateway.baseUrl}/${service}?${new URLSearchParams(params)}`,
    headers: token ? { [kBloomSessionTokenHeader]: token } : {},
  };
}

// When a failed request is the gateway saying the source is busy, how many seconds it asked us
// to wait; otherwise undefined. The gateway answers errors with JSON { code, retryAfterSeconds? }
// and always sends a whole number of seconds, at least 1, with "busy". Any other code
// (badRequest, unavailable, or one added later) is not a reason to wait, so the caller treats
// it as the source being unavailable.
export function gatewayBusyRetryAfterSeconds(
  error: unknown
): number | undefined {
  if (!axios.isAxiosError(error)) return undefined;
  const data = error.response?.data as
    | { code?: string; retryAfterSeconds?: number }
    | undefined;
  return data?.code === "busy" ? data.retryAfterSeconds : undefined;
}
