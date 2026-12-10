import { css } from "@emotion/react";
import { Alert, Button } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import React, { useEffect } from "react";
import { useL10n } from "./localization";
import { SearchResults } from "./SearchResults";
import {
  failedSearch,
  ISearchProvider,
  IImage,
  ISearchReport,
  ISearchResult,
  failedForBeingOffline,
  searchFailureMessage,
  searchWithOneRetryWhenBusy,
} from "./search-providers/imageProvider";
import { SearchBar } from "./SearchBar";
import { BusyCountdown } from "./BusyCountdown";
import { useOnlineStatus } from "./hooks/useOnlineStatus";

// Providers that catch their own failures (see failedSearch) resolve with an error and no
// images, rather than rejecting.
const failedOutright = (result: ISearchResult): boolean =>
  !!result.error && result.images.length === 0;

export const ImageSearch: React.FunctionComponent<{
  provider: ISearchProvider;
  lang: string;
  handleSelection: (item: IImage | undefined) => void;
  // thumbnailUrl of the currently selected image, so its tile can show the ring/badge
  selectedImageKey?: string;
  initialSearchTerm?: string;
  onSearchTermChange?: (term: string) => void;
  onLanguageChange?: (lang: string) => void;
  // Called once per search (not per page) with what was searched for and what came back.
  onSearch?: (report: ISearchReport) => void;
  // Names the user's current Bloom Library login, or undefined when they are not logged in (see
  // IImageGalleryProps.bloomLogin). When the gateway refused a search (no login, or an account
  // that may not use Bloom's keys) and this is a login other than the one the search was sent
  // under, the search runs again.
  bloomLogin?: string;
  // Asks the host to sign the user in to Bloom. Without it, the gallery still says that signing
  // in is needed but offers no button.
  onBloomLibraryLogin?: () => void;
}> = (props) => {
  const l10n = useL10n();
  const theme = useTheme();
  const [searchResult, setSearchResult] = React.useState<ISearchResult>();
  const [isLoading, setIsLoading] = React.useState(false);
  // Counts searches, so the results grid can tell a new search from more pages of the last one.
  const [searchCount, setSearchCount] = React.useState(0);
  const [lastRetrievedPageZeroIndexed, setLastRetrievedPageZeroIndexed] =
    React.useState(0);

  // used for paging
  const [previousSearchTerm, setPreviousSearchTerm] = React.useState("");
  const [previousLanguage, setPreviousLanguage] = React.useState(props.lang);

  // Seconds left before asking a busy source again; undefined when not waiting.
  const [busySecondsLeft, setBusySecondsLeft] = React.useState<number>();
  const [busyCountdown] = React.useState(
    () => new BusyCountdown(setBusySecondsLeft)
  );
  // Numbers the searches, so that a search the user has replaced is ignored when it answers:
  // its results are not shown and its busy answer starts no countdown. A search is replaced by
  // the next search (choosing another language runs one) or by closing this pane, which App
  // does whenever the user picks another source.
  const currentSearch = React.useRef(0);
  // Replaces the current search with none, stopping any countdown it started.
  function abandonCurrentSearch(): void {
    currentSearch.current += 1;
    busyCountdown.cancel();
  }
  useEffect(() => () => abandonCurrentSearch(), []);

  const isOnline = useOnlineStatus();
  const isOfflineFailure = failedForBeingOffline(searchResult, props.provider);
  const errorMessage = searchFailureMessage(searchResult, props.provider, l10n);

  // Stamp each image with the provider it came from, so that the host can report where a chosen
  // image was found instead of having to guess from its URL.
  function withProviderId(images: IImage[]): IImage[] {
    return images.map((image) => ({ ...image, providerId: props.provider.id }));
  }

  // Tell the host what a search did, unless this "search" was really just loading a provider
  // that has no query (the browser-extension queue), where there is no term worth reporting.
  //
  // The host callback is isolated on purpose. It is called from inside the search promise
  // chain, so without this a host whose analytics code threw would land in the chain's catch
  // below -- wiping perfectly good results off the screen and then reporting a second, bogus
  // "the search failed". Telling the host about a search must not be able to change what the
  // user sees.
  function reportSearch(report: ISearchReport): void {
    if (props.provider.justAListNoQuery) return;
    const complain = (error: unknown) =>
      console.log(`onSearch host callback failed: ${error}`);
    try {
      // Promise.resolve covers a host that made onSearch async: the type says it returns void,
      // but nothing stops it, and a rejected promise we did not catch would surface as an
      // unhandled rejection in the host runtime -- which in Bloom means a problem report shown
      // to the user, over analytics. Between the two, every way this can fail is contained.
      void Promise.resolve(props.onSearch?.(report)).catch(complain);
    } catch (error) {
      complain(error);
    }
  }

  // Counts the times the user saved a different key of their own for this source.
  const [ownKeyChanges, setOwnKeyChanges] = React.useState(0);
  // What a request is sent with, now and when the latest request was sent: the host's login and
  // the count of the user's own keys. A busy source is asked again after a countdown, by which
  // time either may have changed.
  type Credentials = { login?: string; ownKeyChanges: number };
  const credentials = React.useRef<Credentials>({ ownKeyChanges: 0 });
  credentials.current = { login: props.bloomLogin, ownKeyChanges };
  const credentialsOfRequest = React.useRef<Credentials>({ ownKeyChanges: 0 });
  useEffect(
    () => props.provider.onOwnKeyChange?.(() => setOwnKeyChanges((n) => n + 1)),
    [props.provider]
  );

  // Gets one page of results for the current search, asking a busy source once more after the
  // wait it asked for, which counts down in front of the user. If the search is replaced before
  // it answers, the returned promise never settles, and a busy answer starts no countdown.
  function searchPage(
    term: string,
    pageZeroIndexed: number,
    language: string
  ): Promise<ISearchResult> {
    const search = currentSearch.current;
    const isCurrent = () => search === currentSearch.current;
    return new Promise((resolve, reject) => {
      searchWithOneRetryWhenBusy(
        () => {
          credentialsOfRequest.current = credentials.current;
          return props.provider.search(term, pageZeroIndexed, language);
        },
        (seconds) =>
          isCurrent() ? busyCountdown.wait(seconds) : new Promise<void>(() => {})
      ).then(
        (result) => isCurrent() && resolve(result),
        (reason) => isCurrent() && reject(reason)
      );
    });
  }

  function searchForImages(term: string, language: string): void {
    abandonCurrentSearch();
    setIsLoading(true);
    setSearchCount((count) => count + 1);
    setLastRetrievedPageZeroIndexed(0);
    // Clear existing results immediately for new searches
    setSearchResult(undefined);
    searchPage(term, 0, language)
      .then((result: ISearchResult) => {
        props.handleSelection(undefined);
        setSearchResult({ ...result, images: withProviderId(result.images) });
        setIsLoading(false);
        reportSearch({
          term,
          providerId: props.provider.id,
          language,
          // Report a failure as the failed search it is, not as a search that found nothing.
          resultCount: failedOutright(result)
            ? undefined
            : (result.totalImages ?? result.images.length),
          error: result.error,
        });
      })
      .catch((reason) => {
        console.log(`Image search failed: ${reason}`);
        // Show the failure, rather than an empty pane that looks like nothing happened.
        setSearchResult(failedSearch(props.provider.label, reason));
        setIsLoading(false);
        reportSearch({
          term,
          providerId: props.provider.id,
          language,
          error: `${reason}`,
        });
      });
  }

  // Once the user logs in, logs in as someone else, or saves a key of their own, ask again for
  // the page that the gateway refused, so that its results appear without the user having to
  // search again: the first page, or the next page after the images already shown. The change
  // may come before or after the refusal arrives, so this compares the login and key now with
  // the ones the refused request was sent with.
  useEffect(() => {
    const sentWith = credentialsOfRequest.current;
    const loginChanged = !!props.bloomLogin && props.bloomLogin !== sentWith.login;
    const ownKeyChanged = ownKeyChanges !== sentWith.ownKeyChanges;
    if (!searchResult?.gatewayRefusal || isLoading || !(loginChanged || ownKeyChanged))
      return;
    if (searchResult.images.length > 0) loadNextPage();
    else searchForImages(previousSearchTerm, previousLanguage);
  }, [props.bloomLogin, ownKeyChanges, searchResult]);

  // Until the user signs in (or saves a key of their own), a search would only be refused again.
  const needsSignIn = searchResult?.gatewayRefusal === "needsLogin";
  // A selected image's details take the place of the source's "More", where the user can save a
  // key of their own instead of signing in, so signing in being needed clears the selection.
  useEffect(() => {
    if (needsSignIn) props.handleSelection(undefined);
  }, [needsSignIn]);

  function loadNextPage(): void {
    if (searchResult && !isLoading) {
      const nextPage = lastRetrievedPageZeroIndexed + 1;
      setIsLoading(true);
      // Don't clear existing results while loading more
      searchPage(previousSearchTerm, nextPage, previousLanguage)
        .then((result: ISearchResult) => {
          setSearchResult({
            ...result,
            images: [...searchResult.images, ...withProviderId(result.images)],
            // Keep the count. Leaving it out here is what used to make the "N images" label
            // vanish the moment the user scrolled far enough to load a second page: this
            // replaces the whole result object, so an absent totalImages reads as "this
            // provider does not report a total". Providers that do report one send it with
            // every page; falling back to the total we already had covers any that do not.
            totalImages: result.totalImages ?? searchResult.totalImages,
          });
          // A provider that caught its own failure resolves rather than rejecting. Stay on the
          // page before it, so that scrolling again (say, once back online) retries the page
          // that failed instead of skipping over its images.
          if (!failedOutright(result)) setLastRetrievedPageZeroIndexed(nextPage);
          setIsLoading(false);
        })
        .catch((reason) => {
          console.log(`Image search failed: ${reason}`);
          // Keep the images we already have; just say why there are no more.
          setSearchResult({
            ...failedSearch(props.provider.label, reason),
            images: searchResult.images,
            totalImages: searchResult.totalImages,
          });
          setIsLoading(false);
        });
    }
  }

  useEffect(() => {
    setSearchResult(undefined);
    // Changing the source invalidates the current selection.
    props.handleSelection(undefined);
    // If this is just a list with no query capability, load it immediately
    if (props.provider.justAListNoQuery) {
      searchForImages("unused", props.lang);
    }
  }, [props.provider, props.lang]);

  return (
    <div
      css={css`
        display: flex;
        flex-direction: column;
        flex: 1;
        min-height: 0;
        min-width: 0;
      `}
    >
      <div
        css={css`
          display: flex;
          flex-direction: row;
          align-items: center;
          flex: none;
          margin-bottom: 24px;
        `}
      >
        {props.provider.logo && (
          <img
            src={props.provider.logo}
            alt={props.provider.label}
            css={css`
              height: 30px;
              margin-right: 10px;
            `}
          />
        )}
        <h2
          css={css`
            margin: 0;
            font-size: 1.3em;
          `}
        >
          {props.provider.label}
        </h2>
      </div>
      <div
        css={css`
          flex: none;
        `}
      >
        <SearchBar
          provider={props.provider}
          initialLanguage={props.lang}
          initialSearchTerm={props.initialSearchTerm}
          onSearchTermChange={props.onSearchTermChange}
          disabled={needsSignIn}
          onSearch={(term, lang) => {
            searchForImages(term, lang);
            // store the term and language for paging
            setPreviousSearchTerm(term);
            if (lang !== previousLanguage) {
              props.onLanguageChange?.(lang);
            }
            setPreviousLanguage(lang);
          }}
        />
        {/* Only a hint (see useOnlineStatus); a failed search is the real check. Once one has
            failed for being offline, its message says the same thing, so this one steps aside. */}
        {!props.provider.local && !isOnline && !isOfflineFailure && (
          <Alert severity="warning" sx={{ marginTop: 2 }}>
            {l10n("ImageLibrary.ComputerSeemsOffline", "This computer seems to be offline. Searching {0} needs an internet connection.", props.provider.label)}
          </Alert>
        )}
        {busySecondsLeft !== undefined && (
          <Alert severity="info" sx={{ marginTop: 2 }}>
            {l10n("ImageLibrary.SourceBusy", "{0} is busy. Trying again in {1} seconds…", props.provider.label, `${busySecondsLeft}`)}
          </Alert>
        )}
        {needsSignIn && (
          <Alert
            severity="warning"
            sx={{ marginTop: 2, "& .MuiAlert-message": { flex: 1 } }}
          >
            {l10n("Account.SignInToUseFeature", "To use this feature you need to be signed into Bloom.")}
            {props.onBloomLibraryLogin && (
              <div
                css={css`
                  display: flex;
                  justify-content: flex-end;
                  margin-top: 8px;
                `}
              >
                <Button
                  variant="contained"
                  size="small"
                  onClick={props.onBloomLibraryLogin}
                >
                  {l10n("Account.SignIn", "Sign In")}
                </Button>
              </div>
            )}
          </Alert>
        )}
        {searchResult?.gatewayRefusal === "blocked" && (
          <Alert severity="error" sx={{ marginTop: 2 }}>
            {l10n("ImageLibrary.ProblemReachingSource", "There was a problem reaching {0}. If this continues, use the option under \"More\" on the right.", props.provider.label)}
          </Alert>
        )}
        {searchResult?.totalImages !== undefined && (
          <div
            css={css`
              color: ${theme.palette.text.secondary};
              font-size: 14px;
              margin: 14px 2px 16px;
            `}
          >
            {l10n("ImageLibrary.ImageCount", "{0} images", searchResult.totalImages.toLocaleString())}
          </div>
        )}
      </div>
      {/* SearchResults is where errors are shown, so it is needed for a failed search too,
          even one that brought back no images at all. */}
      {(isLoading ||
        (searchResult &&
          (searchResult.images.length > 0 || searchResult.error))) && (
        <SearchResults
          images={searchResult?.images || []}
          handleSelection={props.handleSelection}
          isLoading={isLoading}
          error={errorMessage}
          // Until the login or the user's own key changes, more pages would only be refused again.
          onBottomReached={
            searchResult?.gatewayRefusal ? undefined : () => loadNextPage()
          }
          selectedImageKey={props.selectedImageKey}
          searchId={searchCount}
        />
      )}
      {searchResult &&
        searchResult.images.length === 0 &&
        !isLoading &&
        !searchResult.error && (
          <div
            css={css`
              flex: none;
              margin-top: 20px;
              color: ${theme.palette.text.secondary};
            `}
          >
            {l10n("ImageLibrary.NoMatchesFound", "No matches found")}
          </div>
        )}
    </div>
  );
};

export const About: React.FunctionComponent<{ provider: ISearchProvider }> = (
  props
) => {
  return (
    <div
      css={css`
        flex: none;
      `}
    >
      {props.provider.aboutComponent && props.provider.aboutComponent()}
    </div>
  );
};
