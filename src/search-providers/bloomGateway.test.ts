import { describe, it, expect } from "vitest";
import { AxiosError } from "axios";
import { answeredError } from "./answeredError";
import { gatewayBusyRetryAfterSeconds } from "./bloomGateway";

describe("gatewayBusyRetryAfterSeconds", () => {
  it("gives the wait the gateway asked for", () => {
    expect(
      gatewayBusyRetryAfterSeconds(
        answeredError(429, { code: "busy", retryAfterSeconds: 12 })
      )
    ).toBe(12);
  });

  it("gives no wait for any other code or a network failure", () => {
    expect(
      gatewayBusyRetryAfterSeconds(answeredError(503, { code: "unavailable" }))
    ).toBeUndefined();
    expect(
      gatewayBusyRetryAfterSeconds(new AxiosError("Network Error", "ERR_NETWORK"))
    ).toBeUndefined();
    expect(gatewayBusyRetryAfterSeconds(new Error("boom"))).toBeUndefined();
  });
});
