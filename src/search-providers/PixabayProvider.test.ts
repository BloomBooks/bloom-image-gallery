import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import axios, { AxiosError, AxiosHeaders } from "axios";
import { answeredError } from "./answeredError";
import { Pixabay, scaledToFit } from "./PixabayProvider";
import {
  searchFailureMessage,
  searchWithOneRetryWhenBusy,
} from "./imageProvider";
import { defaultL10n } from "../localization";
import {
  IBloomGateway,
  kBloomSessionTokenHeader,
  kDefaultGateway,
} from "./bloomGateway";

// The production gateway, with a user logged in to Bloom Library.
const loggedIn = (token: string): IBloomGateway => ({
  ...kDefaultGateway,
  getSessionToken: () => token,
});
import { PixabayMetadataProvider } from "../metadata-providers/Pixabay-metadata-provider";

describe("scaledToFit", () => {
  it("scales a landscape image so its width is the maximum", () => {
    expect(scaledToFit(6000, 4000, 1280)).toEqual({ width: 1280, height: 853 });
  });

  it("scales a portrait image so its height is the maximum", () => {
    expect(scaledToFit(3000, 4500, 1280)).toEqual({ width: 853, height: 1280 });
  });

  it("leaves an image that already fits alone", () => {
    expect(scaledToFit(800, 600, 1280)).toEqual({ width: 800, height: 600 });
  });
});

const kGateway = "https://api.bloomlibrary.org/v1/gateway/pixabay";

// A stand-in for the browser's localStorage, which the node test environment lacks.
function fakeLocalStorage(): Storage {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear(),
    key: (index: number) => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
}

// A failed request to Pixabay whose URL carries the user's own key, as axios reports it.
function failedRequestWithKey(key: string) {
  const error = answeredError(400, "[ERROR 400] Invalid or missing API key");
  error.config = { headers: new AxiosHeaders(), url: `https://pixabay.com/api/?key=${key}&q=cat` };
  return error;
}

// Everything the code under test passed to console.error, as one string.
function loggedErrors(spy: ReturnType<typeof vi.spyOn>): string {
  return JSON.stringify(spy.mock.calls);
}

// The headers the provider last sent with its request.
function requestedHeaders(get: ReturnType<typeof vi.spyOn>): Record<string, string> {
  return (get.mock.calls.at(-1)![1] as { headers: Record<string, string> })
    .headers;
}

// The query parameters of the URL the provider last asked axios for.
function requestedUrl(get: ReturnType<typeof vi.spyOn>): URL {
  return new URL(get.mock.calls.at(-1)![0] as string);
}

describe("Pixabay search", () => {
  let get: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubGlobal("localStorage", fakeLocalStorage());
    vi.spyOn(console, "error").mockImplementation(() => {});
    get = vi
      .spyOn(axios, "get")
      .mockResolvedValue({ data: { totalHits: 0, hits: [] } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("searches through the gateway when there is no key", async () => {
    const pixabay = new Pixabay();
    await pixabay.search("red bus", 1, "fr");
    const url = requestedUrl(get);
    expect(`${url.origin}${url.pathname}`).toBe(kGateway);
    expect(url.searchParams.get("q")).toBe("red bus");
    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.has("key")).toBe(false);
  });

  it("uses the gateway the host names", async () => {
    await new Pixabay({
      gateway: {
        baseUrl: "https://staging-api.bloomlibrary.org/v1/gateway",
        getSessionToken: () => undefined,
      },
    }).search("cat", 0, "en");
    expect(requestedUrl(get).href).toMatch(
      /^https:\/\/staging-api\.bloomlibrary\.org\/v1\/gateway\/pixabay\?/
    );
  });

  it("calls Pixabay directly with the user's own key", async () => {
    await new Pixabay({ initialKey: "my-key" }).search("cat", 0, "de");
    const url = requestedUrl(get);
    expect(url.origin).toBe("https://pixabay.com");
    expect(url.searchParams.get("key")).toBe("my-key");
    expect(url.searchParams.get("safesearch")).toBe("true");
  });

  it("goes back to the gateway when the user clears their key", async () => {
    const pixabay = new Pixabay({ initialKey: "my-key" });
    localStorage.setItem("pixabayApiKey", "");
    await pixabay.search("cat", 0, "en");
    expect(requestedUrl(get).href.startsWith(kGateway)).toBe(true);
  });

  it("reports the wait when the gateway says Pixabay is busy", async () => {
    get.mockRejectedValue(
      answeredError(429, { code: "busy", retryAfterSeconds: 12 })
    );
    const result = await new Pixabay().search("cat", 0, "en");
    expect(result.retryAfterSeconds).toBe(12);
    expect(result.images).toEqual([]);
  });

  it("says Pixabay is still busy, without a third request, when the retry is busy too", async () => {
    get.mockRejectedValue(
      answeredError(429, { code: "busy", retryAfterSeconds: 12 })
    );
    const pixabay = new Pixabay();
    const result = await searchWithOneRetryWhenBusy(
      () => pixabay.search("cat", 0, "en"),
      async () => {}
    );
    expect(searchFailureMessage(result, pixabay, defaultL10n)).toBe(
      "Pixabay is still busy. Please try again in a few minutes."
    );
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("sends the Bloom Library session token to the gateway", async () => {
    await new Pixabay({ gateway: loggedIn("r:token") }).search("cat", 0, "en");
    expect(requestedUrl(get).href.startsWith(kGateway)).toBe(true);
    expect(requestedHeaders(get)).toEqual({ [kBloomSessionTokenHeader]: "r:token" });
  });

  it("sends the token the host has now, not the one it had when the gallery opened", async () => {
    let token: string | undefined = undefined;
    const pixabay = new Pixabay({ gateway: { ...kDefaultGateway, getSessionToken: () => token } });
    await pixabay.search("cat", 0, "en");
    expect(requestedHeaders(get)).toEqual({});
    token = "r:after-login";
    await pixabay.search("cat", 0, "en");
    expect(requestedHeaders(get)).toEqual({ [kBloomSessionTokenHeader]: "r:after-login" });
  });

  it("never sends the session token to Pixabay with the user's own key", async () => {
    await new Pixabay({
      initialKey: "my-key",
      gateway: loggedIn("r:token"),
    }).search("cat", 0, "en");
    expect(requestedUrl(get).origin).toBe("https://pixabay.com");
    expect(JSON.stringify(get.mock.calls)).not.toContain("r:token");
  });

  // The error codes that come with these answers are not settled, so only the status counts.
  it.each([
    [401, "needsLogin"],
    [403, "blocked"],
  ])("reads a gateway %i as the refusal %s, whatever its error code", async (status, refusal) => {
    get.mockRejectedValue(answeredError(status, { code: "someCodeNotYetSettled" }));
    const pixabay = new Pixabay();
    const result = await pixabay.search("cat", 0, "en");
    expect(result.gatewayRefusal).toBe(refusal);
    expect(result.images).toEqual([]);
    // The gallery shows its own message instead of the error text.
    expect(searchFailureMessage(result, pixabay, defaultL10n)).toBeUndefined();
  });

  it.each([401, 403])(
    "does not blame the Bloom Library login when Pixabay itself answers %i",
    async (status) => {
      get.mockRejectedValue(answeredError(status, `[ERROR ${status}]`));
      const result = await new Pixabay({ initialKey: "my-key" }).search("cat", 0, "en");
      expect(result.gatewayRefusal).toBeUndefined();
      expect(result.error).toBeTruthy();
    }
  );

  it("treats an unknown error code as unavailable, with no wait", async () => {
    get.mockRejectedValue(answeredError(503, { code: "somethingNew" }));
    const result = await new Pixabay().search("cat", 0, "en");
    expect(result.retryAfterSeconds).toBeUndefined();
    expect(result.error).toBeTruthy();
    expect(result.offline).toBe(false);
  });

  it("never logs the user's own key when a search fails", async () => {
    const logged = vi.mocked(console.error);
    get.mockRejectedValue(failedRequestWithKey("my-secret-key"));
    await new Pixabay({ initialKey: "my-secret-key" }).search("cat", 0, "en");
    expect(logged).toHaveBeenCalled();
    expect(loggedErrors(logged)).not.toContain("my-secret-key");
  });

  it("treats a response the browser could not read as offline", async () => {
    // Cloudflare's own errors carry no CORS headers, so they arrive with no response.
    get.mockRejectedValue(new AxiosError("Network Error", "ERR_NETWORK"));
    const result = await new Pixabay().search("cat", 0, "en");
    expect(result.retryAfterSeconds).toBeUndefined();
    expect(result.offline).toBe(true);
  });
});

describe("Pixabay pasted-link lookup", () => {
  let get: ReturnType<typeof vi.spyOn>;
  const pageUrl = "https://pixabay.com/illustrations/bus-8142339/";
  const imageUrl = "https://pixabay.com/images/download/bus-8142339_640.jpg";

  beforeEach(() => {
    vi.stubGlobal("localStorage", fakeLocalStorage());
    vi.spyOn(console, "error").mockImplementation(() => {});
    get = vi.spyOn(axios, "get").mockResolvedValue({
      data: {
        hits: [
          { webformatWidth: 640, webformatHeight: 480, size: 1000, user: "ann" },
        ],
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("looks the image up through the gateway when there is no key", async () => {
    const image = await new PixabayMetadataProvider().getMetadata(
      pageUrl,
      imageUrl
    );
    const url = requestedUrl(get);
    expect(`${url.origin}${url.pathname}`).toBe(kGateway);
    expect(url.searchParams.get("id")).toBe("8142339");
    expect(url.searchParams.has("key")).toBe(false);
    expect(image?.credits).toContain("ann");
  });

  it("looks the image up through the gateway the host names", async () => {
    await new PixabayMetadataProvider({
      baseUrl: "https://staging-api.bloomlibrary.org/v1/gateway",
      getSessionToken: () => undefined,
    }).getMetadata(pageUrl, imageUrl);
    const url = requestedUrl(get);
    expect(`${url.origin}${url.pathname}`).toBe(
      "https://staging-api.bloomlibrary.org/v1/gateway/pixabay"
    );
    expect(url.searchParams.get("id")).toBe("8142339");
  });

  it("never logs the user's own key when a lookup fails", async () => {
    localStorage.setItem("pixabayApiKey", "my-secret-key");
    const logged = vi.mocked(console.error);
    get.mockRejectedValue(failedRequestWithKey("my-secret-key"));
    await new PixabayMetadataProvider().getMetadata(pageUrl, imageUrl);
    expect(logged).toHaveBeenCalled();
    expect(loggedErrors(logged)).not.toContain("my-secret-key");
  });

  it("looks the image up directly with the user's own key", async () => {
    localStorage.setItem("pixabayApiKey", "my-key");
    await new PixabayMetadataProvider().getMetadata(pageUrl, imageUrl);
    const url = requestedUrl(get);
    expect(url.origin).toBe("https://pixabay.com");
    expect(url.searchParams.get("key")).toBe("my-key");
    expect(url.searchParams.get("id")).toBe("8142339");
  });

  it("sends the Bloom Library session token with a gateway lookup, and not with the user's own key", async () => {
    const lookUp = () =>
      new PixabayMetadataProvider(loggedIn("r:token")).getMetadata(
        pageUrl,
        imageUrl
      );
    await lookUp();
    expect(requestedHeaders(get)).toEqual({ [kBloomSessionTokenHeader]: "r:token" });
    localStorage.setItem("pixabayApiKey", "my-key");
    await lookUp();
    expect(requestedHeaders(get)).toEqual({});
  });
});
