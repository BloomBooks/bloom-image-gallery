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
import { ImageSearch } from "./ImageSearch";
import {
  IImage,
  ISearchProvider,
  ISearchResult,
} from "./search-providers/imageProvider";
import { stubObservers } from "./stubObservers";

const kLoginMessage =
  /To search Pixabay with Bloom's API key, log in to Bloom Library/;
const kBlockedMessage =
  /This Bloom Library account cannot search Pixabay with Bloom's API key/;

// A source whose searches answer with whatever the test queues, and then with no images.
function fakeSource(...answers: ISearchResult[]) {
  const search = vi.fn(
    async (): Promise<ISearchResult> => answers.shift() ?? { images: [] }
  );
  const provider: ISearchProvider = {
    label: "Pixabay",
    id: "pixabay",
    isReady: true,
    search,
  };
  return { provider, search };
}

const kNeedsLogin: ISearchResult = {
  images: [],
  error: "Failed to fetch images from Pixabay: 401",
  gatewayRefusal: "needsLogin",
};

const kBlocked: ISearchResult = {
  images: [],
  error: "Failed to fetch images from Pixabay: 403",
  gatewayRefusal: "blocked",
};

type Props = React.ComponentProps<typeof ImageSearch>;

function renderSearch(props: Partial<Props> & Pick<Props, "provider">) {
  const all: Props = { lang: "en", handleSelection: () => {}, ...props };
  const view = render(<ImageSearch {...all} />);
  return {
    rerender: (changes: Partial<Props>) =>
      view.rerender(<ImageSearch {...all} {...changes} />),
  };
}

// Scrolls the results grid to its end, which asks for the next page. jsdom does no layout, so
// every element reads as scrolled to its end; the event goes to each element because the grid
// has no accessible name to find it by.
function scrollToBottom() {
  document.querySelectorAll("div").forEach((div) => fireEvent.scroll(div));
}

function searchFor(term: string) {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: term } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
}

describe("ImageSearch when the gateway refuses a search", () => {
  beforeEach(() => {
    stubObservers();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("says a login is needed, in place of the error text, with no button when the host cannot log in", async () => {
    const { provider } = fakeSource(kNeedsLogin);
    renderSearch({ provider });
    searchFor("cat");
    expect(await screen.findByText(kLoginMessage)).toBeTruthy();
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Log in to Bloom Library" })
    ).toBeNull();
  });

  it("says the account cannot use Bloom's key, with no login button, when the gateway blocks it", async () => {
    const { provider, search } = fakeSource(
      kBlocked,
      { images: [], totalImages: 0 }
    );
    const view = renderSearch({ provider, onBloomLibraryLogin: () => {} });
    searchFor("cat");
    expect(await screen.findByText(kBlockedMessage)).toBeTruthy();
    expect(screen.queryByText(kLoginMessage)).toBeNull();
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Log in to Bloom Library" })
    ).toBeNull();
    // Logging in as someone else may be allowed, so a different token asks again.
    view.rerender({ bloomSessionToken: "r:other-account" });
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(kBlockedMessage)).toBeNull());
  });

  it("asks the host to log in when the user clicks the login button", async () => {
    const { provider } = fakeSource(kNeedsLogin);
    const onBloomLibraryLogin = vi.fn();
    renderSearch({ provider, onBloomLibraryLogin });
    searchFor("cat");
    fireEvent.click(
      await screen.findByRole("button", { name: "Log in to Bloom Library" })
    );
    expect(onBloomLibraryLogin).toHaveBeenCalledTimes(1);
  });

  it("searches again, and drops the message, when the host gives it a new token", async () => {
    const { provider, search } = fakeSource(kNeedsLogin, {
      images: [],
      totalImages: 0,
    });
    const view = renderSearch({ provider });
    searchFor("red bus");
    await screen.findByText(kLoginMessage);
    view.rerender({ bloomSessionToken: "r:after-login" });
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    expect(search.mock.calls[1]).toEqual(["red bus", 0, "en"]);
    await waitFor(() => expect(screen.queryByText(kLoginMessage)).toBeNull());
  });

  it("searches again when the login finishes before the refusal arrives", async () => {
    let refuse: (result: ISearchResult) => void = () => {};
    const { provider, search } = fakeSource();
    search.mockImplementationOnce(
      () => new Promise<ISearchResult>((resolve) => (refuse = resolve))
    );
    const view = renderSearch({ provider });
    searchFor("cat");
    view.rerender({ bloomSessionToken: "r:after-login" });
    refuse(kNeedsLogin);
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(kLoginMessage)).toBeNull());
  });

  it("does not search again when a search sent with the token still needs a login", async () => {
    const { provider, search } = fakeSource(kNeedsLogin, kNeedsLogin);
    const view = renderSearch({ provider });
    searchFor("cat");
    await screen.findByText(kLoginMessage);
    view.rerender({ bloomSessionToken: "r:expired" });
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(search).toHaveBeenCalledTimes(2);
    expect(screen.getByText(kLoginMessage)).toBeTruthy();
  });

  it("asks again for the refused page, keeping the images already shown, after a login", async () => {
    const image = (n: number) =>
      ({ thumbnailUrl: `https://example.com/${n}.jpg`, size: 0, type: "?" }) as IImage;
    const { provider, search } = fakeSource(
      { images: [image(1)], totalImages: 2 },
      kNeedsLogin,
      { images: [image(2)], totalImages: 2 }
    );
    const view = renderSearch({ provider });
    searchFor("red bus");
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    scrollToBottom();
    await screen.findByText(kLoginMessage);
    // More scrolling asks for nothing while a login is needed.
    scrollToBottom();
    expect(search).toHaveBeenCalledTimes(2);
    view.rerender({ bloomSessionToken: "r:after-login" });
    await waitFor(() => expect(search).toHaveBeenCalledTimes(3));
    expect(search.mock.calls[2]).toEqual(["red bus", 1, "en"]);
    await waitFor(() => expect(screen.queryByText(kLoginMessage)).toBeNull());
  });

  it("does not search again when a busy source's retry, sent after a login, is refused", async () => {
    const { provider, search } = fakeSource(
      { images: [], error: "busy", retryAfterSeconds: 1 },
      kNeedsLogin
    );
    const view = renderSearch({ provider });
    searchFor("cat");
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    // The user logs in during the countdown, so the retry carries the new token.
    view.rerender({ bloomSessionToken: "r:refused" });
    await screen.findByText(kLoginMessage, undefined, { timeout: 3000 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("does not search again for a new token when the last search did not need one", async () => {
    const { provider, search } = fakeSource({ images: [], totalImages: 0 });
    const view = renderSearch({ provider });
    searchFor("cat");
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    view.rerender({ bloomSessionToken: "r:token" });
    view.rerender({ bloomSessionToken: "r:token2" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(search).toHaveBeenCalledTimes(1);
  });
});
