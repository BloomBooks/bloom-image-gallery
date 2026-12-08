import axios from "axios";

// Bloom's API gateway, which holds Bloom-owned keys for online image sources so that users need
// none of their own. Each source is a service under the base URL ({base}/pixabay). A host can
// point the gallery at another copy (Bloom uses this for staging).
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
