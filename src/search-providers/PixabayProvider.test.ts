import { afterEach, beforeEach, describe, it, expect, vi } from "vite-plus/test";
import axios, { AxiosError, AxiosHeaders } from "axios";
import { answeredError } from "./answeredError";
import { Pixabay, scaledToFit } from "./PixabayProvider";
import {
  searchFailureMessage,
  searchWithOneRetryWhenBusy,
} from "./imageProvider";
import { defaultL10n } from "../localization";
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

// Where a host such as Bloom points the gallery: its own server, which passes each request on to
// the gateway with the user's Bloom Library login.
const kHostGateway = "http://localhost:8089/bloom/api/gateway";
const kGateway = `${kHostGateway}/pixabay`;

// A Pixabay source as the gallery makes it, with the host's gateway and, if given, the user's key.
function newPixabay(initialKey?: string): Pixabay {
  return new Pixabay({ initialKey, gatewayBaseUrl: kHostGateway });
}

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
    const pixabay = newPixabay();
    await pixabay.search("red bus", 1, "fr");
    const url = requestedUrl(get);
    expect(`${url.origin}${url.pathname}`).toBe(kGateway);
    expect(url.searchParams.get("q")).toBe("red bus");
    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.has("key")).toBe(false);
  });

  it("calls Pixabay directly with the user's own key", async () => {
    await newPixabay("my-key").search("cat", 0, "de");
    const url = requestedUrl(get);
    expect(url.origin).toBe("https://pixabay.com");
    expect(url.searchParams.get("key")).toBe("my-key");
    expect(url.searchParams.get("safesearch")).toBe("true");
  });

  it.each([
    ["through the gateway", undefined],
    ["with the user's own key", "my-key"],
  ])("searches in the given language %s", async (_route, key) => {
    await newPixabay(key).search("pied", 0, "fr");
    expect(requestedUrl(get).searchParams.get("lang")).toBe("fr");
  });

  it("uses only the language part of a tag that has a region", async () => {
    await newPixabay().search("cat", 0, "zh-CN");
    expect(requestedUrl(get).searchParams.get("lang")).toBe("zh");
  });

  it("names no language when Pixabay does not support it", async () => {
    await newPixabay("my-key").search("cat", 0, "sw");
    expect(requestedUrl(get).searchParams.has("lang")).toBe(false);
  });

  it("goes back to the gateway when the user clears their key", async () => {
    const pixabay = newPixabay("my-key");
    localStorage.setItem("pixabayApiKey", "");
    await pixabay.search("cat", 0, "en");
    expect(requestedUrl(get).href.startsWith(kGateway)).toBe(true);
  });

  it("reports the wait when the gateway says Pixabay is busy", async () => {
    get.mockRejectedValue(
      answeredError(429, { code: "busy", retryAfterSeconds: 12 })
    );
    const result = await newPixabay().search("cat", 0, "en");
    expect(result.retryAfterSeconds).toBe(12);
    expect(result.images).toEqual([]);
  });

  it("says Pixabay is still busy, without a third request, when the retry is busy too", async () => {
    get.mockRejectedValue(
      answeredError(429, { code: "busy", retryAfterSeconds: 12 })
    );
    const pixabay = newPixabay();
    const result = await searchWithOneRetryWhenBusy(
      () => pixabay.search("cat", 0, "en"),
      async () => {}
    );
    expect(searchFailureMessage(result, pixabay, defaultL10n)).toBe(
      "Pixabay is still busy. Please try again in a few minutes."
    );
    expect(get).toHaveBeenCalledTimes(2);
  });

  // The error codes that come with these answers are not settled, so only the status counts.
  it.each([
    [401, "needsLogin"],
    [403, "blocked"],
  ])("reads a gateway %i as the refusal %s, whatever its error code", async (status, refusal) => {
    get.mockRejectedValue(answeredError(status, { code: "someCodeNotYetSettled" }));
    const pixabay = newPixabay();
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
      const result = await newPixabay("my-key").search("cat", 0, "en");
      expect(result.gatewayRefusal).toBeUndefined();
      expect(result.error).toBeTruthy();
    }
  );

  it("treats an unknown error code as unavailable, with no wait", async () => {
    get.mockRejectedValue(answeredError(503, { code: "somethingNew" }));
    const result = await newPixabay().search("cat", 0, "en");
    expect(result.retryAfterSeconds).toBeUndefined();
    expect(result.error).toBeTruthy();
    expect(result.offline).toBe(false);
  });

  it("never logs the user's own key when a search fails", async () => {
    const logged = vi.mocked(console.error);
    get.mockRejectedValue(failedRequestWithKey("my-secret-key"));
    await newPixabay("my-secret-key").search("cat", 0, "en");
    expect(logged).toHaveBeenCalled();
    expect(loggedErrors(logged)).not.toContain("my-secret-key");
  });

  it("treats a response the browser could not read as offline", async () => {
    // Cloudflare's own errors carry no CORS headers, so they arrive with no response.
    get.mockRejectedValue(new AxiosError("Network Error", "ERR_NETWORK"));
    const result = await newPixabay().search("cat", 0, "en");
    expect(result.retryAfterSeconds).toBeUndefined();
    expect(result.offline).toBe(true);
  });

  it("treats a host that could not reach the gateway as offline", async () => {
    get.mockRejectedValue(answeredError(502, { code: "unreachable" }));
    const result = await newPixabay().search("cat", 0, "en");
    expect(result.gatewayRefusal).toBeUndefined();
    expect(result.offline).toBe(true);
  });

  it("does not treat other gateway failures as offline", async () => {
    get.mockRejectedValue(answeredError(502, { code: "somethingElse" }));
    const result = await newPixabay().search("cat", 0, "en");
    expect(result.offline).toBe(false);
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
    const image = await new PixabayMetadataProvider(kHostGateway).getMetadata(
      pageUrl,
      imageUrl
    );
    const url = requestedUrl(get);
    expect(`${url.origin}${url.pathname}`).toBe(kGateway);
    expect(url.searchParams.get("id")).toBe("8142339");
    expect(url.searchParams.has("key")).toBe(false);
    expect(image?.credits).toContain("ann");
  });

  it("never logs the user's own key when a lookup fails", async () => {
    localStorage.setItem("pixabayApiKey", "my-secret-key");
    const logged = vi.mocked(console.error);
    get.mockRejectedValue(failedRequestWithKey("my-secret-key"));
    await new PixabayMetadataProvider(kHostGateway).getMetadata(pageUrl, imageUrl);
    expect(logged).toHaveBeenCalled();
    expect(loggedErrors(logged)).not.toContain("my-secret-key");
  });

  it("looks the image up directly with the user's own key", async () => {
    localStorage.setItem("pixabayApiKey", "my-key");
    await new PixabayMetadataProvider(kHostGateway).getMetadata(pageUrl, imageUrl);
    const url = requestedUrl(get);
    expect(url.origin).toBe("https://pixabay.com");
    expect(url.searchParams.get("key")).toBe("my-key");
    expect(url.searchParams.get("id")).toBe("8142339");
  });
});
