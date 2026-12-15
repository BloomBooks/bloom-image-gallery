// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import axios from "axios";
import App, { IImageGalleryProps } from "./App";
import { answeredError } from "./search-providers/answeredError";
import { stubObservers } from "./stubObservers";

// Where a host such as Bloom points the gallery: its own server, which passes each request on to
// the gateway with the user's Bloom Library login.
const kHostGateway = "http://localhost:8089/bloom/api/gateway";

// The gallery as a host shows it, with Pixabay picked and "cat" searched for.
async function searchPixabay(props: Partial<IImageGalleryProps> = {}) {
  const all: IImageGalleryProps = {
    onConfirmSelection: () => {},
    gatewayBaseUrl: kHostGateway,
    ...props,
  };
  const view = render(<App {...all} />);
  fireEvent.click(await screen.findByRole("button", { name: "Pixabay" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "cat" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  return {
    rerender: (changes: Partial<IImageGalleryProps>) =>
      view.rerender(<App {...all} {...changes} />),
  };
}

describe("App and the Bloom Library login", () => {
  let get: ReturnType<typeof vi.spyOn>;
  // Whether the host's server has a login to add to the requests it passes on.
  let hostIsLoggedIn: boolean;
  // The URLs of the Pixabay searches the gallery sent, in order.
  const searches = () =>
    get.mock.calls
      .map((call) => `${call[0]}`)
      .filter((url) => url.includes("/gateway/pixabay"));

  beforeEach(() => {
    stubObservers();
    localStorage.clear();
    hostIsLoggedIn = false;
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    get = vi.spyOn(axios, "get").mockImplementation(async (url) => {
      if (url.startsWith("https://pixabay.com/api/")) {
        return { data: { totalHits: 0, hits: [] } };
      }
      if (url.includes("/gateway/pixabay")) {
        // Refuse a search that the host could not log in, as the gateway will.
        if (!hostIsLoggedIn) throw answeredError(401, { code: "loginRequired" });
        return { data: { totalHits: 0, hits: [] } };
      }
      // No local collections.
      throw new Error("not found");
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("searches through the gateway the host names", async () => {
    await searchPixabay();
    await waitFor(() => expect(searches()).toHaveLength(1));
    expect(searches()[0].startsWith(`${kHostGateway}/pixabay?`)).toBe(true);
  });

  it("searches again after the host logs the user in, without sending the login marker anywhere", async () => {
    const onBloomLibraryLogin = vi.fn();
    const view = await searchPixabay({ onBloomLibraryLogin });
    fireEvent.click(await screen.findByRole("button", { name: "Sign In" }));
    expect(onBloomLibraryLogin).toHaveBeenCalledTimes(1);
    hostIsLoggedIn = true;
    view.rerender({ onBloomLibraryLogin, bloomLogin: "login-marker-1" });
    await waitFor(() => expect(searches()).toHaveLength(2));
    expect(await screen.findByText("No matches found")).toBeTruthy();
    expect(JSON.stringify(get.mock.calls)).not.toContain("login-marker-1");
  });

  it("searches Pixabay directly once a signed-out user saves a key of their own, and only once", async () => {
    await searchPixabay();
    await screen.findByText(/you need to be signed into Bloom/);
    const pixabayCalls = () =>
      get.mock.calls.filter((call) => `${call[0]}`.startsWith("https://pixabay.com/api/"));
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const field = screen.getByLabelText("Pixabay API Key");
    fireEvent.change(field, { target: { value: "my-key" } });
    fireEvent.blur(field);
    await waitFor(() => expect(pixabayCalls()).toHaveLength(1));
    expect(`${pixabayCalls()[0][0]}`).toContain("q=cat");
    expect(await screen.findByText("No matches found")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Search" })).toHaveProperty("disabled", false);
    // Leaving the field again, with the same key, searches no more.
    fireEvent.focus(field);
    fireEvent.blur(field);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(pixabayCalls()).toHaveLength(1);
  });
});

describe("App and the search language", () => {
  let get: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    stubObservers();
    localStorage.clear();
    get = vi.spyOn(axios, "get").mockImplementation(async (url) => {
      if (url.endsWith("/local-collections/collections")) {
        return {
          data: { collections: ["Art Of Reading"], languages: ["en", "fr"] },
        };
      }
      if (url.includes("/gateway/pixabay")) {
        return { data: { totalHits: 0, hits: [] } };
      }
      return { data: [] };
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // The language of the one search sent to a URL containing this.
  const languageSearched = async (urlPart: string) => {
    const searches = () =>
      get.mock.calls
        .map((call) => `${call[0]}`)
        .filter((url) => url.includes(urlPart));
    await waitFor(() => expect(searches()).toHaveLength(1));
    return new URL(searches()[0]).searchParams.get("lang");
  };

  it("searches Pixabay in the UI language, and a source with a language menu in the menu's language", async () => {
    await searchPixabay({
      lang: "en",
      uiLang: "fr",
      localCollectionsBaseUrl: "http://localhost:8089/bloom/api/imageGallery",
    });
    expect(await languageSearched("/gateway/pixabay")).toBe("fr");

    fireEvent.click(
      await screen.findByRole("button", { name: "Art Of Reading" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Search" }));
    expect(await languageSearched("/local-collections/search")).toBe("en");
  });
});
