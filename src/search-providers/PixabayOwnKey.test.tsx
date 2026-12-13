// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Pixabay } from "./PixabayProvider";

// Pixabay's "More" section, opened, where the user can enter a key of their own.
function showKeyField(pixabay: Pixabay): HTMLElement {
  const About = () => pixabay.aboutComponent();
  render(<About />);
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  return screen.getByLabelText("Pixabay API Key");
}

function enterKey(field: HTMLElement, key: string) {
  fireEvent.change(field, { target: { value: key } });
  fireEvent.blur(field);
}

describe("Pixabay's own-key listeners", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("are told only when the saved key changes, not each time the field loses focus", () => {
    const pixabay = new Pixabay({ gatewayBaseUrl: "https://gateway.test" });
    const listener = vi.fn();
    pixabay.onOwnKeyChange(listener);
    const field = showKeyField(pixabay);

    fireEvent.blur(field); // still no key
    expect(listener).not.toHaveBeenCalled();
    enterKey(field, "my-key");
    expect(listener).toHaveBeenCalledTimes(1);
    fireEvent.blur(field);
    enterKey(field, "  my-key ");
    expect(listener).toHaveBeenCalledTimes(1);
    // Removing the key changes it too: searches go back through the gateway.
    enterKey(field, "");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("are told when a pasted key differs from the saved one", async () => {
    let clipboard = "pasted-key";
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { readText: async () => clipboard },
    });
    const pixabay = new Pixabay({ gatewayBaseUrl: "https://gateway.test" });
    const listener = vi.fn();
    pixabay.onOwnKeyChange(listener);
    showKeyField(pixabay);
    const paste = screen.getByRole("button", { name: "Paste API key from clipboard" });

    fireEvent.click(paste);
    await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    fireEvent.click(paste);
    await waitFor(() => expect(localStorage.getItem("pixabayApiKey")).toBe("pasted-key"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(listener).toHaveBeenCalledTimes(1);
    clipboard = "another-key";
    fireEvent.click(paste);
    await waitFor(() => expect(listener).toHaveBeenCalledTimes(2));
  });

  it("are no longer told once they unsubscribe", () => {
    const pixabay = new Pixabay({ gatewayBaseUrl: "https://gateway.test" });
    const listener = vi.fn();
    const unsubscribe = pixabay.onOwnKeyChange(listener);
    const field = showKeyField(pixabay);
    unsubscribe();
    enterKey(field, "my-key");
    expect(listener).not.toHaveBeenCalled();
  });
});
