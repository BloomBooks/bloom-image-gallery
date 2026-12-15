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
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  IconButton,
  InputAdornment,
  TextField,
} from "@mui/material";
import {
  ContentPaste as ContentPasteIcon,
  ExpandMore as ExpandMoreIcon,
} from "@mui/icons-material";
import React, { useState } from "react";
import { useLocalStorageString } from "./useLocalStorageString";
import { interpolateJsx, useL10n } from "../localization";
import {
  gatewayBusyRetryAfterSeconds,
  gatewayRefusal,
  gatewayRequestUrl,
  gatewayUnreachable,
} from "./bloomGateway";

// We download largeImageURL, which Pixabay's API docs (https://pixabay.com/api/docs/)
// describe as scaled to a maximum width or height of 1280px. The search results only give
// the original's dimensions (imageWidth/imageHeight), not largeImageURL's, so we work out
// the downloaded copy's size from the original using this limit (see scaledToFit).
// If Pixabay changes the limit, update this value, or the sizes we show will be wrong.
// Ordinary API keys can't get anything bigger: imageURL and fullHDURL require accounts
// approved for full API access.
const kLargeImageMaxDimension = 1280;

// How many images Pixabay returns per page. The gateway asks Pixabay for the same number.
const kPerPage = 20;

// The languages Pixabay can search in, from the `lang` parameter in its API docs.
const kPixabayLanguages = new Set([
  "cs", "da", "de", "en", "es", "fr", "id", "it", "hu", "nl", "no", "pl", "pt",
  "ro", "sk", "fi", "sv", "tr", "vi", "th", "bg", "ru", "el", "ja", "ko", "zh",
]);

// The `lang` parameter for a search in the language with this BCP 47 tag, or no parameter when
// Pixabay does not support the language; Pixabay then searches in English.
function languageParam(languageTag: string): Record<string, string> {
  const lang = languageTag.split(/[-_]/)[0].toLowerCase();
  return kPixabayLanguages.has(lang) ? { lang } : {};
}

// The URL for a Pixabay API request. With the user's own key we call Pixabay directly; without
// one we go through Bloom's gateway, which adds the key, safe search and page size, and passes
// back Pixabay's JSON unchanged.
export function pixabayRequestUrl(
  params: Record<string, string>,
  gatewayBaseUrl: string
): string {
  const ownKey = ownPixabayKey();
  if (!ownKey) {
    return gatewayRequestUrl(gatewayBaseUrl, "pixabay", params);
  }
  const direct: Record<string, string> = { key: ownKey, ...params };
  if (direct.q !== undefined) {
    direct.safesearch = "true";
    direct.per_page = `${kPerPage}`;
  }
  return `https://pixabay.com/api/?${new URLSearchParams(direct)}`;
}

// Where the gallery keeps the Pixabay key the user entered (or the host supplied).
const kKeyStorageName = "pixabayApiKey";

// The Pixabay key the user entered (or the host supplied), or null when there is none.
export function ownPixabayKey(): string | null {
  return localStorage.getItem(kKeyStorageName) || null;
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
  private readonly onKeyChange?: (key: string) => void;
  private readonly gatewayBaseUrl: string;
  private readonly ownKeyListeners = new Set<() => void>();

  constructor(options: {
    initialKey?: string;
    onKeyChange?: (key: string) => void;
    gatewayBaseUrl: string;
  }) {
    this.onKeyChange = options.onKeyChange;
    this.gatewayBaseUrl = options.gatewayBaseUrl;
    // Seed localStorage from the host-provided key only if it was never set (null).
    // If the user explicitly cleared it (empty string), respect that choice.
    if (options.initialKey &&localStorage.getItem(kKeyStorageName) === null) {
      localStorage.setItem(kKeyStorageName, options.initialKey);
    }
  }

  // Pixabay needs no key of the user's own: without one, searches go through Bloom's gateway.
  public readonly isReady = true;

  public onOwnKeyChange(listener: () => void): () => void {
    this.ownKeyListeners.add(listener);
    return () => this.ownKeyListeners.delete(listener);
  }


  public async search(
    searchTerm: string,
    pageZeroIndexed: number,
    language: string
  ): Promise<ISearchResult> {
    // Check if we've already received all available results
    if (this.totalHits > 0 && pageZeroIndexed * kPerPage >= this.totalHits) {
      return { images: [] };
    }

    // Only an answer that came through the gateway can carry its refusals, waits and codes.
    const viaGateway = !ownPixabayKey();
    try {
      const response = await axios.get<PixabayResponse>(
        pixabayRequestUrl(
          {
            q: searchTerm,
            page: `${pageZeroIndexed + 1}`,
            ...languageParam(language),
          },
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
      // Not the error object itself: its request URL can hold the user's own key.
      console.error(`Pixabay search failed: ${error}`);
      const failed = failedSearch("Pixabay", error);
      if (!viaGateway) return failed;
      return {
        ...failed,
        offline: failed.offline || gatewayUnreachable(error),
        retryAfterSeconds: gatewayBusyRetryAfterSeconds(error),
        gatewayRefusal: gatewayRefusal(error),
      };
    }
  }

  public aboutComponent(): JSX.Element {
    const l10n = useL10n();
    const [apiKey, setApiKey] = useLocalStorageString(kKeyStorageName);
    const [keyInTextField, setKeyInTextField] = useState(
      ownPixabayKey() ?? ""
    );
    // Saves the key the user entered (an empty one means none), tells the host, and tells the
    // listeners if it differs from the saved one. The field saves each time it loses focus, so
    // most saves change nothing.
    const saveKey = (key: string) => {
      const changed = key !== (ownPixabayKey() ?? "");
      setKeyInTextField(key);
      setApiKey(key);
      this.onKeyChange?.(key);
      if (changed) this.ownKeyListeners.forEach((listener) => listener());
    };

    return (
      <>
        <ProviderSummary title={l10n("ImageLibrary.AboutPixabay", "About Pixabay")}>
          {l10n("ImageLibrary.PixabayDescription", "Pixabay is a large collection of images that may be used for free without attribution.")}
        </ProviderSummary>
        <StandardDisclaimer />
        <Accordion
          disableGutters
          elevation={0}
          sx={{ backgroundColor: "transparent", "&::before": { display: "none" } }}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ paddingLeft: 0 }}>
            {l10n("ImageLibrary.More", "More")}
          </AccordionSummary>
          <AccordionDetails sx={{ paddingLeft: 0, paddingRight: 0 }}>
            {!apiKey && (
              <Alert severity="info" sx={{ marginBottom: 2 }}>
                {l10n("ImageLibrary.PixabayOwnApiKeyInstructions", "This search normally uses Bloom's own API key. If you encounter problems, you have the option of searching Pixabay with your own API key:")}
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
                saveKey(keyInTextField.trim());
              }}
              fullWidth
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      aria-label={l10n("ImageLibrary.PasteApiKeyFromClipboard", "Paste API key from clipboard")}
                      title={l10n("EditTab.PasteButton", "Paste")}
                      edge="end"
                      onClick={async () => {
                        saveKey((await navigator.clipboard.readText()).trim());
                      }}
                    >
                      <ContentPasteIcon />
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />
          </AccordionDetails>
        </Accordion>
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
