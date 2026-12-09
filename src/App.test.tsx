// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
import { kBloomSessionTokenHeader } from "./search-providers/bloomGateway";
import { stubObservers } from "./stubObservers";

// The gallery as a host shows it, with Pixabay picked and "cat" searched for.
async function searchPixabay(props: Partial<IImageGalleryProps> = {}) {
  const all: IImageGalleryProps = { onConfirmSelection: () => {}, ...props };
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
  // The headers of each request to the Pixabay gateway, in order.
  const gatewayHeaders = () =>
    get.mock.calls
      .filter((call) => `${call[0]}`.includes("/gateway/pixabay"))
      .map((call) => (call[1] as { headers: Record<string, string> }).headers);

  beforeEach(() => {
    stubObservers();
    localStorage.clear();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    get = vi.spyOn(axios, "get").mockImplementation(async (url, config) => {
      if (url.includes("/gateway/pixabay")) {
        // Refuse a search that carries no token, as the gateway will.
        const headers = config?.headers as Record<string, string>;
        if (!headers[kBloomSessionTokenHeader])
          throw answeredError(401, { code: "loginRequired" });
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

  it("sends the host's token to the gateway", async () => {
    await searchPixabay({ bloomSessionToken: "r:token" });
    await waitFor(() => expect(gatewayHeaders()).toHaveLength(1));
    expect(gatewayHeaders()[0]).toEqual({
      [kBloomSessionTokenHeader]: "r:token",
    });
  });

  it("searches again with the new token after the host logs the user in", async () => {
    const onBloomLibraryLogin = vi.fn();
    const view = await searchPixabay({ onBloomLibraryLogin });
    fireEvent.click(
      await screen.findByRole("button", { name: "Log in to Bloom Library" })
    );
    expect(onBloomLibraryLogin).toHaveBeenCalledTimes(1);
    view.rerender({ onBloomLibraryLogin, bloomSessionToken: "r:after-login" });
    await waitFor(() => expect(gatewayHeaders()).toHaveLength(2));
    expect(gatewayHeaders()[1]).toEqual({
      [kBloomSessionTokenHeader]: "r:after-login",
    });
    expect(await screen.findByText("No matches found")).toBeTruthy();
  });
});
