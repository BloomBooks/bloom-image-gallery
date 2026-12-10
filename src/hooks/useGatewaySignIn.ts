import React, { useEffect } from "react";
import {
  IImage,
  ISearchProvider,
  ISearchResult,
} from "../search-providers/imageProvider";

// What a request is sent with: the host's login, and the generation of the user's own key,
// which goes up each time they save a different key for this source. ImageSearch never sees the
// key itself, only that it changed.
type Credentials = { login?: string; ownKeyGeneration: number };

// Handles a search that Bloom's gateway refused: it says when signing in is needed and, once the
// user signs in, signs in as someone else, or saves a key of their own, asks again for the page
// that was refused, so that its results appear without the user having to search again.
export function useGatewaySignIn(options: {
  provider: ISearchProvider;
  // The host's current Bloom Library login (see IImageGalleryProps.bloomLogin).
  bloomLogin?: string;
  searchResult?: ISearchResult;
  isLoading: boolean;
  // Asks again for the page that was refused: the first page, or the next page after the images
  // already shown.
  retryRefusedPage: () => void;
  handleSelection: (item: IImage | undefined) => void;
}): {
  // Until the user signs in (or saves a key of their own), a search would only be refused again.
  needsSignIn: boolean;
  // Call as each request is sent, to record the login and key it is sent with.
  requestSent: () => void;
} {
  const { provider, bloomLogin, searchResult, isLoading } = options;
  const [ownKeyGeneration, setOwnKeyGeneration] = React.useState(0);
  // The credentials now, and those of the latest request. A busy source is asked again after a
  // countdown, by which time either may have changed, so they are read as the request is sent.
  const credentials = React.useRef<Credentials>({ ownKeyGeneration: 0 });
  credentials.current = { login: bloomLogin, ownKeyGeneration };
  const credentialsOfRequest = React.useRef<Credentials>({
    ownKeyGeneration: 0,
  });
  useEffect(
    () => provider.onOwnKeyChange?.(() => setOwnKeyGeneration((n) => n + 1)),
    [provider],
  );

  // The change may come before or after the refusal arrives, so this compares the login and key
  // now with the ones the refused request was sent with.
  useEffect(() => {
    const sentWith = credentialsOfRequest.current;
    const loginChanged = !!bloomLogin && bloomLogin !== sentWith.login;
    const ownKeyChanged = ownKeyGeneration !== sentWith.ownKeyGeneration;
    if (
      !searchResult?.gatewayRefusal ||
      isLoading ||
      !(loginChanged || ownKeyChanged)
    )
      return;
    options.retryRefusedPage();
  }, [bloomLogin, ownKeyGeneration, searchResult]);

  const needsSignIn = searchResult?.gatewayRefusal === "needsLogin";
  // A selected image's details take the place of the source's "More", where the user can save a
  // key of their own instead of signing in, so signing in being needed clears the selection.
  useEffect(() => {
    if (needsSignIn) options.handleSelection(undefined);
  }, [needsSignIn]);

  return {
    needsSignIn,
    requestSent: () => {
      credentialsOfRequest.current = credentials.current;
    },
  };
}
