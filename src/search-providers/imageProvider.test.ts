import { describe, it, expect, vi } from "vite-plus/test";
import { AxiosError } from "axios";
import { answeredError } from "./answeredError";
import {
  failedSearch,
  isNetworkError,
  ISearchResult,
  searchFailureMessage,
  searchWithOneRetryWhenBusy,
} from "./imageProvider";
import { defaultL10n } from "../localization";

describe("isNetworkError", () => {
  it("is true for an axios error with no response", () => {
    expect(isNetworkError(new AxiosError("Network Error", "ERR_NETWORK"))).toBe(
      true
    );
  });

  it("is false for an axios error the server answered", () => {
    expect(isNetworkError(answeredError(400, ""))).toBe(false);
  });

  it("is true for the TypeError fetch throws when the network is down", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
  });

  it("is false for other errors", () => {
    expect(isNetworkError(new Error("something else"))).toBe(false);
    expect(isNetworkError(new TypeError("x is undefined"))).toBe(false);
  });
});

describe("failedSearch", () => {
  it("marks a network failure as offline", () => {
    const result = failedSearch(
      "Openverse",
      new AxiosError("Network Error", "ERR_NETWORK")
    );
    expect(result.images).toEqual([]);
    expect(result.offline).toBe(true);
    expect(result.error).toContain("Openverse");
  });

  it("does not mark other failures as offline", () => {
    const result = failedSearch("Pixabay", new Error("bad key"));
    expect(result.images).toEqual([]);
    expect(result.offline).toBe(false);
    expect(result.error).toContain("bad key");
  });
});

describe("searchWithOneRetryWhenBusy", () => {
  const busy: ISearchResult = { images: [], error: "busy", retryAfterSeconds: 7 };
  const found: ISearchResult = { images: [{ thumbnailUrl: "t" } as never] };

  it("does not wait when the source answers", async () => {
    const search = vi.fn().mockResolvedValue(found);
    const wait = vi.fn().mockResolvedValue(undefined);
    expect(await searchWithOneRetryWhenBusy(search, wait)).toBe(found);
    expect(wait).not.toHaveBeenCalled();
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("waits as long as a busy source asked, then searches once more", async () => {
    const search = vi
      .fn()
      .mockResolvedValueOnce(busy)
      .mockResolvedValueOnce(found);
    const wait = vi.fn().mockResolvedValue(undefined);
    expect(await searchWithOneRetryWhenBusy(search, wait)).toBe(found);
    expect(wait).toHaveBeenCalledWith(7);
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("waits at most 60 seconds, then still searches once more", async () => {
    const search = vi
      .fn()
      .mockResolvedValueOnce({ ...busy, retryAfterSeconds: 3600 })
      .mockResolvedValueOnce(found);
    const wait = vi.fn().mockResolvedValue(undefined);
    expect(await searchWithOneRetryWhenBusy(search, wait)).toBe(found);
    expect(wait).toHaveBeenCalledWith(60);
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("does not search before the wait is over", async () => {
    const search = vi.fn().mockResolvedValue(busy);
    let endWait = () => {};
    const wait = () => new Promise<void>((resolve) => (endWait = resolve));
    const done = searchWithOneRetryWhenBusy(search, wait);
    await Promise.resolve();
    await Promise.resolve();
    expect(search).toHaveBeenCalledTimes(1);
    endWait();
    await done;
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("gives up after one retry if the source is still busy", async () => {
    const search = vi.fn().mockResolvedValue(busy);
    const wait = vi.fn().mockResolvedValue(undefined);
    const result = await searchWithOneRetryWhenBusy(search, wait);
    expect(search).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledTimes(1);
    expect(result.error).toBe("busy");
  });
});

describe("searchFailureMessage", () => {
  const online = { label: "Pixabay" };
  const failure = { images: [], error: "Failed to fetch images from Pixabay: boom" };

  it("says an online source could not be reached", () => {
    expect(searchFailureMessage({ ...failure, offline: true }, online, defaultL10n)).toBe(
      "Could not reach Pixabay. Check that this computer is connected to the internet."
    );
  });

  it("shows the error itself when a local collection fails to answer", () => {
    const local = { label: "My Images", local: true };
    expect(searchFailureMessage({ ...failure, offline: true }, local, defaultL10n)).toBe(
      failure.error
    );
  });

  it("says a source is still busy", () => {
    expect(
      searchFailureMessage({ ...failure, retryAfterSeconds: 5 }, online, defaultL10n)
    ).toBe("Pixabay is still busy. Please try again in a few minutes.");
  });

  it("shows the error itself for any other failure, and nothing for a search that worked", () => {
    expect(searchFailureMessage(failure, online, defaultL10n)).toBe(failure.error);
    expect(searchFailureMessage({ images: [] }, online, defaultL10n)).toBeUndefined();
  });
});
