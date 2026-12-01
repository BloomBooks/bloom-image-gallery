import axios from "axios";
import logo from "./pixabay.png?inline";
import {
  failedSearch,
  IImage,
  ISearchProvider,
  ISearchResult,
  ProviderSummary,
  StandardDisclaimer,
} from "./imageProvider";
import { Alert, IconButton, InputAdornment, TextField } from "@mui/material";
import { ContentPaste as ContentPasteIcon } from "@mui/icons-material";
import React, { useState } from "react";
import { useLocalStorageString } from "./useLocalStorageString";
import { interpolateJsx, useL10n } from "../localization";

// We download largeImageURL, which Pixabay's API docs (https://pixabay.com/api/docs/)
// describe as scaled to a maximum width or height of 1280px. The search results only give
// the original's dimensions (imageWidth/imageHeight), not largeImageURL's, so we work out
// the downloaded copy's size from the original using this limit (see scaledToFit).
// If Pixabay changes the limit, update this value, or the sizes we show will be wrong.
// Ordinary API keys can't get anything bigger: imageURL and fullHDURL require accounts
// approved for full API access.
const kLargeImageMaxDimension = 1280;

// Bloom's API gateway, which holds a Bloom-owned Pixabay key so that users need none of their
// own. A host can point the gallery at another copy (Bloom uses this for staging).
export const kDefaultGatewayBaseUrl = "https://api.bloomlibrary.org/v1/gateway";

// The language codes Pixabay's API accepts (https://pixabay.com/api/docs/). The gateway checks
// the language itself; this list is only for the user's own key, when we call Pixabay directly.
const kPixabayLanguages = new Set(
  "cs da de en es fr id it hu nl no pl pt ro sk fi sv tr vi th bg ru el ja ko zh".split(" ")
);

// The URL for a Pixabay API request. With the user's own key we call Pixabay directly, as
// Bloom always did; without one we go through Bloom's gateway, which adds the key, safe search
// and page size, and passes back Pixabay's JSON unchanged.
export function pixabayRequestUrl(
  params: Record<string, string>,
  ownKey: string | null,
  gatewayBaseUrl: string
): string {
  if (!ownKey) {
    return `${gatewayBaseUrl}/pixabay?${new URLSearchParams(params)}`;
  }
  const direct: Record<string, string> = { key: ownKey, ...params };
  if (direct.lang && !kPixabayLanguages.has(direct.lang)) delete direct.lang;
  if (direct.q !== undefined) {
    direct.safesearch = "true";
    direct.per_page = "20";
  }
  return `https://pixabay.com/api/?${new URLSearchParams(direct)}`;
}

// When a failed request is the gateway saying Pixabay is busy, how many seconds it asked us to
// wait; otherwise undefined. The gateway answers errors with JSON { code, retryAfterSeconds? }.
// Any code other than "busy" (badRequest, unavailable, or one added later) is not a reason to
// wait, so the caller treats it as Pixabay being unavailable.
export function busyRetryAfterSeconds(error: unknown): number | undefined {
  if (!axios.isAxiosError(error)) return undefined;
  const data = error.response?.data as
    | { code?: string; retryAfterSeconds?: number }
    | undefined;
  if (data?.code !== "busy" || typeof data.retryAfterSeconds !== "number")
    return undefined;
  return Math.max(1, Math.ceil(data.retryAfterSeconds));
}

// The Pixabay key the user entered (or the host supplied), or null when there is none.
export function ownPixabayKey(): string | null {
  return localStorage.getItem("pixabayApiKey") || null;
}

// The size Pixabay serves an image at when it scales it so neither side exceeds
// maxDimension. It never enlarges a smaller image.
export function scaledToFit(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number } {
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

export class Pixabay implements ISearchProvider {
  public label = "Pixabay";
  public id = "pixabay";
  public logo = logo;
  private totalHits: number = 0;
  onReadyStateChange?: () => void;
  private readonly onKeyChange?: (key: string) => void;
  private readonly gatewayBaseUrl: string;

  constructor(options?: {
    initialKey?: string;
    onKeyChange?: (key: string) => void;
    gatewayBaseUrl?: string;
  }) {
    this.onKeyChange = options?.onKeyChange;
    this.gatewayBaseUrl = options?.gatewayBaseUrl ?? kDefaultGatewayBaseUrl;
    // Seed localStorage from the host-provided key only if it was never set (null).
    // If the user explicitly cleared it (empty string), respect that choice.
    if (options?.initialKey && localStorage.getItem("pixabayApiKey") === null) {
      localStorage.setItem("pixabayApiKey", options.initialKey);
    }
  }

  // Pixabay needs no key of the user's own: without one, searches go through Bloom's gateway.
  public readonly isReady = true;

  public async search(
    searchTerm: string,
    pageZeroIndexed: number,
    language: string
  ): Promise<ISearchResult> {
    const perPage = 20;
    // Check if we've already received all available results
    if (this.totalHits > 0 && pageZeroIndexed * perPage >= this.totalHits) {
      return { images: [] };
    }

    try {
      const response = await axios.get<PixabayResponse>(
        pixabayRequestUrl(
          { q: searchTerm, page: `${pageZeroIndexed + 1}`, lang: language },
          ownPixabayKey(),
          this.gatewayBaseUrl
        )
      );

      // Store the total hits for pagination
      this.totalHits = response.data.totalHits;

      return {
        images: response.data.hits.map(
          (hit: PixabayImage) => {
            // Describe the file we will download, not the original, which can be several
            // times bigger (BL-17034). Pixabay doesn't give that file's size in bytes, and
            // its CDN sends no CORS header, so the browser can't ask for it either.
            const downloaded = scaledToFit(
              hit.imageWidth,
              hit.imageHeight,
              kLargeImageMaxDimension
            );
            return {
              thumbnailUrl: hit.previewURL,
              // review: we have at least 3 premade sizes and can get a custom size too
              reasonableSizeUrl: hit.webformatURL, // note: with the hit.webformatURL, we can actually request a smaller image if we knew that HD is overkill
              url: hit.largeImageURL, // 1280px max; used as the download URL when confirmed
              sourceWebPage: hit.pageURL,
              sourceWebPageLabel: "View on Pixabay",
              size: 0,
              sizeUnavailable: true,
              type: "?",
              width: downloaded.width,
              height: downloaded.height,
              license: "Pixabay License",
              licenseUrl: "https://pixabay.com/service/license/",
              creator: hit.user,
              credits: hit.user, // photographer holds the copyright under Pixabay License
              raw: hit,
            } as IImage;
          }
        ),
      };
    } catch (error) {
      console.error("Pixabay search failed:", error);
      const retryAfterSeconds = busyRetryAfterSeconds(error);
      if (retryAfterSeconds !== undefined) {
        return {
          images: [],
          error: `Pixabay is busy: ${error}`,
          retryAfterSeconds,
        };
      }
      return failedSearch("Pixabay", error);
    }
  }

  public aboutComponent(): JSX.Element {
    const l10n = useL10n();
    const [apiKey, setApiKey] = useLocalStorageString("pixabayApiKey");
    const [keyInTextField, setKeyInTextField] = useState(
      localStorage.getItem("pixabayApiKey") || ""
    );

    return (
      <>
        <ProviderSummary title={l10n("ImageLibrary.AboutPixabay", "About Pixabay")}>
          {l10n("ImageLibrary.PixabayDescription", "Pixabay is a large collection of images that may be used for free without attribution.")}
        </ProviderSummary>
        {!apiKey && (
          <Alert severity="info" sx={{ marginBottom: 2 }}>
            {l10n("ImageLibrary.PixabayOwnApiKeyInstructions", "You can search Pixabay without an API key. If you would rather use your own key:")}
            <ol>
              <li>
                {interpolateJsx(
                  l10n("ImageLibrary.PixabayOrIfLoggedIn", "{0} or, if already logged in, {1}"),
                  [
                    <a
                      key="login"
                      href="https://pixabay.com/accounts/login/?next=/api/docs/%2523api_search_images"
                      target="_blank"
                      rel="noreferrer"
                    >
                      {l10n("ImageLibrary.PixabayLogIn", "Log in to Pixabay")}
                    </a>,
                    <a
                      key="api-key"
                      href="https://pixabay.com/api/docs/#api_search_images"
                      target="_blank"
                      rel="noreferrer"
                    >
                      {l10n("ImageLibrary.PixabayGoToApiKeyPage", "go to the API key page")}
                    </a>,
                  ]
                )}
              </li>
              <li>{l10n("ImageLibrary.PixabayFindKey", 'Copy the API key shown on that page, next to "Your API key:"')}</li>
              <li>{l10n("ImageLibrary.PixabayStep4", "Paste it below")}</li>
            </ol>
          </Alert>
        )}
        <TextField
          label={l10n("ImageLibrary.PixabayApiKeyLabel", "Pixabay API Key")}
          value={keyInTextField}
          onChange={(e) => setKeyInTextField(e.target.value)}
          onBlur={() => {
            const trimmedKey = keyInTextField.trim();
            if (trimmedKey) {
              setApiKey(trimmedKey);
            } else {
              setApiKey("");
            }
            setKeyInTextField(trimmedKey);
            this.onKeyChange?.(trimmedKey);
            this.onReadyStateChange?.();
          }}
          fullWidth
          sx={{ marginBottom: 2 }}
          InputProps={{
            endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  aria-label={l10n("ImageLibrary.PasteApiKeyFromClipboard", "Paste API key from clipboard")}
                  title={l10n("EditTab.PasteButton", "Paste")}
                  edge="end"
                  onClick={async () => {
                    const text = (await navigator.clipboard.readText()).trim();
                    setKeyInTextField(text);
                    setApiKey(text);
                    this.onKeyChange?.(text);
                    this.onReadyStateChange?.();
                  }}
                >
                  <ContentPasteIcon />
                </IconButton>
              </InputAdornment>
            ),
          }}
        />
        <StandardDisclaimer />
      </>
    );
  }
}

export interface PixabayImage {
  id: number;
  previewURL: string; // 	Low resolution images with a maximum width or height of 150 px (previewWidth x previewHeight).

  /* Medium sized image with a maximum width or height of 640 px (webformatWidth x webformatHeight). URL valid for 24 hours.
    Replace '_640' in any webformatURL value to access other image sizes:
    Replace with '_180' or '_340' to get a 180 or 340 px tall version of the image, respectively. Replace with '_960' to get the image in a maximum dimension of 960 x 720 px.
  */
  webformatURL: string;
  webformatWidth: number;
  webformatHeight: number;

  // Dimensions and size of the original full-resolution image.
  imageWidth: number;
  imageHeight: number;
  imageSize: number; // Size of the original image in bytes.

  largeImageURL: string; // Scaled image with a maximum width/height of 1280px.

  pageURL: string; // URL to the page on Pixabay, where the image can be found.

  // only available if your account has been approved for full API access
  // fullHDURL	Full HD scaled image with a maximum width/height of 1920px.
  fullHDURL: string;
  size: number; // Size of the image in bytes.
  user: string; // User name of the contributor.
}

interface PixabayResponse {
  totalHits: number; // how many we can get from this API
  hits: PixabayImage[];
}
