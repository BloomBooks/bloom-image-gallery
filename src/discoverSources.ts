import axios from "axios";
import { basePathPrefix, port } from "../common/locations";
import type { IImageGalleryProps } from "./App";
import { ISearchProvider } from "./search-providers/imageProvider";
import { Pixabay } from "./search-providers/PixabayProvider";
import { OpenVerse } from "./search-providers/OpenVerseProvider";
import { ArtOfReadingProvider } from "./search-providers/ArtOfReadingProvider";

export interface IDiscoverSourcesOptions extends Pick<
  IImageGalleryProps,
  | "localCollectionsBaseUrl"
  | "initialProviderId"
  | "initialProviderKeys"
  | "onProviderKeysChange"
> {
  /** Called when a source becomes usable or stops being usable (Pixabay's API key). */
  onReadyStateChange: () => void;
  /** Called for each source as it is found, so that the sidebar can list it at once. */
  addSource: (provider: ISearchProvider) => void;
  /** True once the user has picked a file or a source. */
  userHasChosen: () => boolean;
  /** Called at most once, with the source that the gallery opens on. */
  openOn: (provider: ISearchProvider) => void;
}

/**
 * Finds the gallery's sources: the online ones at once, then the collections installed on this
 * computer, which the host lists over HTTP. Then it opens the gallery on the source the host asked
 * for, if it is there and usable (Pixabay needs a key), and otherwise on Openverse.
 *
 * The list of local collections can take most of a second, and the user may pick a file or a
 * source while it comes. Opening a source then would throw their choice away (ImageSearch clears
 * the selection when its source changes), so when the user has chosen, nothing is opened.
 */
export async function discoverSources(
  options: IDiscoverSourcesOptions,
): Promise<void> {
  const pixabay = new Pixabay({
    initialKey: options.initialProviderKeys?.pixabay,
    onKeyChange: (key) =>
      options.onProviderKeysChange?.({ version: 1, pixabay: key }),
  });
  pixabay.onReadyStateChange = options.onReadyStateChange;
  const sources: ISearchProvider[] = [];
  const found = (provider: ISearchProvider) => {
    options.addSource(provider);
    sources.push(provider);
  };
  const openVerse = new OpenVerse();
  found(openVerse);
  found(pixabay);
  // Each local image collection (e.g. Art of Reading) becomes its own source.
  const collectionsBaseUrl =
    options.localCollectionsBaseUrl ??
    `http://localhost:${port}${basePathPrefix}`;
  try {
    const response = await axios.get(
      `${collectionsBaseUrl}/local-collections/collections`,
    );
    type CollectionMeta = {
      name: string;
      licenseUrl?: string;
      credits?: string;
    };
    const { collections, languages } = response.data as {
      // The server returns objects {name, licenseUrl, credits}; accept plain strings
      // too for backward compatibility with older dev servers.
      collections: (CollectionMeta | string)[];
      languages?: string[];
    };
    for (const item of collections) {
      const name = typeof item === "string" ? item : item.name;
      const licenseUrl = typeof item === "object" ? item.licenseUrl : undefined;
      const credits = typeof item === "object" ? item.credits : undefined;
      const provider = new ArtOfReadingProvider(
        name,
        collectionsBaseUrl,
        licenseUrl,
        credits,
      );
      provider.isReady = true;
      provider.languages = languages ?? ["en"];
      found(provider);
    }
  } catch {
    // No local collections available (e.g. server not running in dev).
  }
  if (options.userHasChosen()) return;
  options.openOn(
    sources.find((p) => p.id === options.initialProviderId && p.isReady) ??
      openVerse,
  );
}
