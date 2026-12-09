import axios from "axios";

// Bloom's API gateway, which holds Bloom-owned keys for online image sources so that users need
// none of their own. Each source is a service under the base URL ({base}/pixabay). A host can
// point the gallery at another copy (Bloom uses this for staging), or at its own server, which
// passes the requests on to the gateway along with the user's Bloom Library login.
export const kDefaultGatewayBaseUrl = "https://api.bloomlibrary.org/v1/gateway";

// The URL of a request to one of the gateway's services. The gateway passes the service's own
// JSON back unchanged.
export function gatewayRequestUrl(
  gatewayBaseUrl: string,
  service: string,
  params: Record<string, string>
): string {
  return `${gatewayBaseUrl}/${service}?${new URLSearchParams(params)}`;
}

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

// True when a host that passes requests on to the gateway could not reach the gateway at all. Such
// a host always answers, so it says so with the code "unreachable", and the gallery then says the
// source could not be reached, as it does when the network is down.
export function gatewayUnreachable(error: unknown): boolean {
  return (
    axios.isAxiosError(error) &&
    (error.response?.data as { code?: string } | undefined)?.code ===
      "unreachable"
  );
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
