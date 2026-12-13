// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import React from "react";
import {
  act,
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

const kLoginMessage = /To use this feature you need to be signed into Bloom\./;
const kBlockedMessage =
  /There was a problem reaching Pixabay\. If this continues, use the option under "More" on the right\./;

// A source whose searches answer with whatever the test queues, and then with no images. Like
// Pixabay, it can take a key of the user's own: saveOwnKey stands for the user saving a
// different key.
function fakeSource(...answers: ISearchResult[]) {
  const search = vi.fn(
    async (): Promise<ISearchResult> => answers.shift() ?? { images: [] }
  );
  const ownKeyListeners = new Set<() => void>();
  const provider: ISearchProvider = {
    label: "Pixabay",
    id: "pixabay",
    isReady: true,
    languages: ["en", "fr"],
    search,
    onOwnKeyChange: (listener) => {
      ownKeyListeners.add(listener);
      return () => ownKeyListeners.delete(listener);
    },
  };
  const saveOwnKey = () =>
    act(() => ownKeyListeners.forEach((listener) => listener()));
  return { provider, search, saveOwnKey };
}

// The severity of the alert that holds this text, such as "Warning" or "Error".
function severityOf(text: RegExp): string | undefined {
  const alert = screen.getByText(text).closest(".MuiAlert-root");
  return alert?.className.match(/MuiAlert-standard(\w+)/)?.[1];
}

// The search box, the search button and the language menu.
function searchControls() {
  return [
    screen.getByRole("textbox"),
    screen.getByRole("button", { name: "Search" }),
    screen.getByRole("combobox"),
  ];
}
const isDisabled = (control: HTMLElement) =>
  control.hasAttribute("disabled") ||
  control.getAttribute("aria-disabled") === "true";

const kNeedsLogin: ISearchResult = {
  images: [],
  error: "Failed to fetch images from Pixabay: 401",
  gatewayRefusal: "needsLogin",
};

// An image as a source returns it.
const image = (n: number) =>
  ({ thumbnailUrl: `https://example.com/${n}.jpg`, size: 0, type: "?" }) as IImage;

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

  it("warns that signing in is needed, in place of the error text, with no button when the host cannot sign in", async () => {
    const { provider } = fakeSource(kNeedsLogin);
    renderSearch({ provider });
    searchFor("cat");
    expect(await screen.findByText(kLoginMessage)).toBeTruthy();
    expect(severityOf(kLoginMessage)).toBe("Warning");
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign In" })).toBeNull();
  });

  it("turns off the search controls until the user signs in", async () => {
    const { provider } = fakeSource(kNeedsLogin, { images: [], totalImages: 0 });
    const view = renderSearch({ provider });
    searchFor("cat");
    await screen.findByText(kLoginMessage);
    expect(searchControls().map(isDisabled)).toEqual([true, true, true]);
    view.rerender({ bloomLogin: "login-2" });
    await screen.findByText("No matches found");
    expect(searchControls().map(isDisabled)).toEqual([false, false, false]);
  });

  it("searches again, and turns the controls back on, when the user saves a key of their own", async () => {
    const { provider, search, saveOwnKey } = fakeSource(kNeedsLogin, {
      images: [],
      totalImages: 0,
    });
    renderSearch({ provider });
    searchFor("red bus");
    await screen.findByText(kLoginMessage);
    saveOwnKey();
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    expect(search.mock.calls[1]).toEqual(["red bus", 0, "en"]);
    await waitFor(() => expect(screen.queryByText(kLoginMessage)).toBeNull());
    expect(searchControls().map(isDisabled)).toEqual([false, false, false]);
  });

  it("does not search again for a key of the user's own when the last search was not refused", async () => {
    const { provider, search, saveOwnKey } = fakeSource({ images: [], totalImages: 0 });
    renderSearch({ provider });
    searchFor("cat");
    await screen.findByText("No matches found");
    saveOwnKey();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("shows a refused account a problem reaching the source, with no button and the controls still on", async () => {
    const { provider, search } = fakeSource(
      kBlocked,
      { images: [], totalImages: 0 }
    );
    const view = renderSearch({ provider, onBloomLibraryLogin: () => {} });
    searchFor("cat");
    expect(await screen.findByText(kBlockedMessage)).toBeTruthy();
    expect(severityOf(kBlockedMessage)).toBe("Error");
    expect(screen.queryByText(kLoginMessage)).toBeNull();
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign In" })).toBeNull();
    expect(searchControls().map(isDisabled)).toEqual([false, false, false]);
    // Logging in as someone else may be allowed, so a new login asks again.
    view.rerender({ bloomLogin: "login-other-account" });
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(kBlockedMessage)).toBeNull());
  });

  it("asks the host to sign in when the user clicks Sign In", async () => {
    const { provider } = fakeSource(kNeedsLogin);
    const onBloomLibraryLogin = vi.fn();
    renderSearch({ provider, onBloomLibraryLogin });
    searchFor("cat");
    fireEvent.click(await screen.findByRole("button", { name: "Sign In" }));
    expect(onBloomLibraryLogin).toHaveBeenCalledTimes(1);
  });

  it("searches again, and drops the message, when the host says the login has changed", async () => {
    const { provider, search } = fakeSource(kNeedsLogin, {
      images: [],
      totalImages: 0,
    });
    const view = renderSearch({ provider });
    searchFor("red bus");
    await screen.findByText(kLoginMessage);
    view.rerender({ bloomLogin: "login-2" });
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
    view.rerender({ bloomLogin: "login-2" });
    refuse(kNeedsLogin);
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(kLoginMessage)).toBeNull());
  });

  it("does not search again when a search sent after the login still needs one", async () => {
    const { provider, search } = fakeSource(kNeedsLogin, kNeedsLogin);
    const view = renderSearch({ provider });
    searchFor("cat");
    await screen.findByText(kLoginMessage);
    view.rerender({ bloomLogin: "login-expired" });
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(search).toHaveBeenCalledTimes(2);
    expect(screen.getByText(kLoginMessage)).toBeTruthy();
  });

  it("asks again for the refused page, keeping the images already shown, after a login", async () => {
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
    view.rerender({ bloomLogin: "login-2" });
    await waitFor(() => expect(search).toHaveBeenCalledTimes(3));
    expect(search.mock.calls[2]).toEqual(["red bus", 1, "en"]);
    await waitFor(() => expect(screen.queryByText(kLoginMessage)).toBeNull());
  });

  it("clears the selected image when a later page needs signing in, so that More shows again", async () => {
    const { provider } = fakeSource({ images: [image(1)], totalImages: 2 }, kNeedsLogin);
    const handleSelection = vi.fn();
    renderSearch({ provider, handleSelection });
    searchFor("red bus");
    await screen.findByText("2 images");
    // jsdom lays out no tiles to click, so this checks that the selection is cleared rather than
    // selecting an image first.
    handleSelection.mockClear();
    scrollToBottom();
    await screen.findByText(kLoginMessage);
    expect(handleSelection).toHaveBeenCalledTimes(1);
    expect(handleSelection).toHaveBeenCalledWith(undefined);
  });

  it("does not search again when a busy source's retry, sent after a login, is refused", async () => {
    const { provider, search } = fakeSource(
      { images: [], error: "busy", retryAfterSeconds: 1 },
      kNeedsLogin
    );
    const view = renderSearch({ provider });
    searchFor("cat");
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    // The user logs in during the countdown, so the retry goes out with the new login.
    view.rerender({ bloomLogin: "login-refused" });
    await screen.findByText(kLoginMessage, undefined, { timeout: 3000 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("does not search again for a new login when the last search did not need one", async () => {
    const { provider, search } = fakeSource({ images: [], totalImages: 0 });
    const view = renderSearch({ provider });
    searchFor("cat");
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    view.rerender({ bloomLogin: "login-2" });
    view.rerender({ bloomLogin: "login-3" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(search).toHaveBeenCalledTimes(1);
  });
});
