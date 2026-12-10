import { Alert, Typography } from "@mui/material";
import axios from "axios";
import React, { PropsWithChildren } from "react";
import { L10nFunc, useL10n } from "../localization";
import { BloomMediaMetadata } from "../../common/bloomMediaMetadata";
import type { GatewayRefusal } from "./bloomGateway";

export interface ISearchProvider {
  local?: boolean;
  label: string;
  id: string;
  logo?: string;
  languages?: string[];
  isReady: boolean;
  justAListNoQuery?: boolean; // browser-queue sets this to true
  search(
    searchTerm: string,
    pageZeroIndexed: number,
    language: string
  ): Promise<ISearchResult>;
  checkReadiness?(): Promise<ISearchProvider>;
  aboutComponent?(): JSX.Element;
  // For a source that can use a key of the user's own: calls the listener whenever the user
  // saves a key that differs from the one before, so that a search refused for want of a login
  // can run again with the new key. Returns a function that stops the calls.
  onOwnKeyChange?(listener: () => void): () => void;
}

export interface ISearchResult {
  images: IImage[];
  totalImages?: number;
  error?: string;
  // Set when the source could not be reached at all, which almost always means this computer
  // is offline. The gallery then shows the user a translated message instead of `error`.
  offline?: boolean;
  // Set when the source is busy and asked us to wait this many seconds before asking again.
  retryAfterSeconds?: number;
  // Set when Bloom's gateway refused the search: the user is not logged in to Bloom Library, or
  // their account may not use Bloom's keys. The gallery says why, and asks again when the host
  // says the login has changed or the user saves a key of their own.
  gatewayRefusal?: GatewayRefusal;
}

// The longest the gallery waits for a busy source before asking again. A source may ask for
// longer (Bloom's gateway allows up to an hour), but nobody watches a countdown that long.
const kMaxBusyWaitSeconds = 60;

// Runs a search, and if the source says it is busy, waits as long as it asked (at most
// kMaxBusyWaitSeconds) and runs the search once more. `wait` is where the gallery counts down
// for the user. A source that is still busy the second time gets no further retry: its
// result, error and all, is returned.
export async function searchWithOneRetryWhenBusy(
  search: () => Promise<ISearchResult>,
  wait: (seconds: number) => Promise<void>
): Promise<ISearchResult> {
  const result = await search();
  if (result.retryAfterSeconds === undefined) return result;
  await wait(Math.min(result.retryAfterSeconds, kMaxBusyWaitSeconds));
  return search();
}

// True when a request failed without the server answering at all: an axios error with no
// response, or the TypeError that fetch throws when the network is down.
export function isNetworkError(error: unknown): boolean {
  if (axios.isAxiosError(error)) return !error.response;
  return error instanceof TypeError && /fetch/i.test(error.message);
}

// What a provider (or the gallery, for a provider that threw) returns when a search fails.
// The error text is not translated: it goes into the host's search report as well as being a
// fallback for the user when the failure is not an offline one.
export function failedSearch(sourceName: string, error: unknown): ISearchResult {
  return {
    images: [],
    error: `Failed to fetch images from ${sourceName}: ${error}`,
    offline: isNetworkError(error),
  };
}

// Whether a search failed because its online source could not be reached. A local collection
// can fail to answer too, but that is not about the internet.
export function failedForBeingOffline(
  result: ISearchResult | undefined,
  source: Pick<ISearchProvider, "local">
): boolean {
  return !!result?.offline && !source.local;
}

// What the gallery tells the user about a search that failed, or undefined if it did not fail.
// A source that is still busy after the gallery's one retry gets a message of its own, instead
// of the untranslated error text.
export function searchFailureMessage(
  result: ISearchResult | undefined,
  source: Pick<ISearchProvider, "label" | "local">,
  l10n: L10nFunc
): string | undefined {
  // ImageSearch shows its own message for these, with a Sign In button when signing in would help.
  if (result?.gatewayRefusal) return undefined;
  if (failedForBeingOffline(result, source))
    return l10n("ImageLibrary.CannotReachSource", "Could not reach {0}. Check that this computer is connected to the internet.", source.label);
  if (result?.retryAfterSeconds !== undefined)
    return l10n("ImageLibrary.SourceStillBusy", "{0} is still busy. Please try again in a few minutes.", source.label);
  return result?.error;
}

// What the host is told about a completed search, so that it can record what people search
// for, which source they sent it to, and how much came back. Reported once per search, not
// once per page of results.
//
// Deliberately, a search IS reported again when the user keeps the term and changes only the
// language: the source is queried afresh and hands back different pictures, so it is another
// search by any measure the host cares about. It does mean one idea ("dog", tried in three
// languages) produces several reports, so a count of these is a count of queries, not of
// distinct things people looked for. The language is in every report, which is what lets
// anyone analysing them tell the two apart.
export interface ISearchReport {
  term: string;
  providerId: string;
  language: string;
  // The total the provider claims to have, if it reports one; otherwise the number returned.
  resultCount?: number;
  // Set when the search failed outright, and also when a provider reported a problem
  // alongside results it did manage to return -- so error and resultCount can both be set.
  error?: string;
}

// an IImage is the metadata we will need for storing with the image in Bloom, but also some things that are helpful
// in the image gallery tool for choosing images.
// enhance: an Image could be an array of different available sizes (e.g. pixabay has several), and the user could choose
export interface IImage extends BloomMediaMetadata {
  // Which ISearchProvider this image came from ("pixabay", "openverse", a local collection
  // slug, or "local-disk" for a file the user opened). The gallery stamps this on, so
  // providers do not have to; the host needs it to report where images actually come from.
  providerId?: string;
  thumbnailUrl: string;
  reasonableSizeUrl?: string;
  sourceWebPage?: string;
  sourceWebPageLabel?: string; // link text for sourceWebPage; defaults to "Source"
  size: number;
  // True when size is unknown (0) and the browser can't look it up either, e.g. because
  // the image's server refuses cross-origin HEAD requests (no CORS header).
  sizeUnavailable?: boolean;
  type: string;
  width?: number;
  height?: number;
  raw?: object;
}

export const StandardDisclaimer: React.FunctionComponent<{}> = () => {
  const l10n = useL10n();
  return (
    <Alert severity="info">
      {l10n(
        "ImageLibrary.Disclaimer",
        "These images are not from Bloom or SIL. This tool requests images suitable for general audiences. However, we cannot guarantee that all images will be inoffensive."
      )}
    </Alert>
  );
};

export const ProviderSummary = ({
  title,
  children,
}: PropsWithChildren<{ title?: string }>) => {
  return (
    <Typography
      component="div"
      variant="body1"
      sx={{
        backgroundColor: "#d1e5ff",
        padding: 2,
        borderRadius: 1,
        border: "1px solid #e0e0e0",
        marginTop: 2,
        marginBottom: 2,
      }}
    >
      {title && (
        <Typography
          component="div"
          sx={{ fontWeight: "bold", marginBottom: 1 }}
        >
          {title}
        </Typography>
      )}
      {children}
    </Typography>
  );
};
