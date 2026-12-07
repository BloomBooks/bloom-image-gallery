import { describe, it, expect } from "vitest";
import { AxiosError, AxiosHeaders } from "axios";
import {
  gatewayBusyRetryAfterSeconds,
  gatewayRequestUrl,
} from "./bloomGateway";

// An axios error carrying the HTTP status and JSON body a server answered with.
function answeredError(status: number, data: unknown): AxiosError {
  const error = new AxiosError(`Request failed with status code ${status}`);
  error.response = {
    status,
    statusText: "",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  };
  return error;
}

describe("gatewayRequestUrl", () => {
  it("puts the service under the base URL and encodes the parameters", () => {
    expect(
      gatewayRequestUrl("https://example.org/v1/gateway", "pixabay", {
        q: "red bus",
        page: "2",
      })
    ).toBe("https://example.org/v1/gateway/pixabay?q=red+bus&page=2");
  });
});

describe("gatewayBusyRetryAfterSeconds", () => {
  it("gives the wait the gateway asked for", () => {
    expect(
      gatewayBusyRetryAfterSeconds(
        answeredError(429, { code: "busy", retryAfterSeconds: 12 })
      )
    ).toBe(12);
  });

  it("rounds a fractional wait up, and waits at least one second", () => {
    expect(
      gatewayBusyRetryAfterSeconds(
        answeredError(429, { code: "busy", retryAfterSeconds: 2.1 })
      )
    ).toBe(3);
    expect(
      gatewayBusyRetryAfterSeconds(
        answeredError(429, { code: "busy", retryAfterSeconds: 0 })
      )
    ).toBe(1);
  });

  it("gives no wait for any other code, a busy answer without a wait, or a network failure", () => {
    expect(
      gatewayBusyRetryAfterSeconds(answeredError(503, { code: "unavailable" }))
    ).toBeUndefined();
    expect(
      gatewayBusyRetryAfterSeconds(answeredError(429, { code: "busy" }))
    ).toBeUndefined();
    expect(
      gatewayBusyRetryAfterSeconds(new AxiosError("Network Error", "ERR_NETWORK"))
    ).toBeUndefined();
    expect(gatewayBusyRetryAfterSeconds(new Error("boom"))).toBeUndefined();
  });
});
