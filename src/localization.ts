import React, { useCallback, useContext } from "react";

export type L10nFunc = (
  id: string,
  english: string,
  p0?: string,
  p1?: string
) => string;

function applyParams(s: string, p0?: string, p1?: string): string {
  if (p0 !== undefined) s = s.replace("{0}", p0);
  if (p1 !== undefined) s = s.replace("{1}", p1);
  return s;
}

// The English text with its parameters filled in, used when the host gives no translations.
export const defaultL10n: L10nFunc = (_id, english, p0, p1) =>
  applyParams(english, p0, p1);

export const LocalizationContext =
  React.createContext<L10nFunc>(defaultL10n);

export function useL10n(): L10nFunc {
  return useContext(LocalizationContext);
}

/** Every user-visible string in the gallery, keyed by localization ID with English as the default value.
 *  The gallery passes this to getLocalizations on mount to fetch all translations in one round-trip.
 *  localization.test.ts keeps this in step with the l10n() calls. Each ID also needs a trans-unit
 *  in one of BloomDesktop's DistFiles/localization/en/*.xlf files, which nothing here can check. */
export const ALL_GALLERY_STRINGS: Record<string, string> = {
  // Reused from Bloom's existing strings
  "Common.Cancel": "Cancel",
  "Common.Copyright": "Copyright",
  "Common.Dimensions": "Dimensions",
  "Common.FileSize": "File size",
  "Common.License": "License",
  "EditTab.PasteButton": "Paste",

  // Account strings, general enough for any feature that needs the user signed in to Bloom
  "Account.SignIn": "Sign In",
  "Account.SignInToUseFeature":
    "To use this feature you need to be signed into Bloom.",

  // Image library strings
  "ImageLibrary.AboutArtOfReading": "About Art of Reading",
  // These belong to the Openverse provider, which the gallery does not offer, and
  // Bloom's XLF no longer carries them. If Openverse is reinstated, these entries and
  // Bloom's trans-units for them come back together.
  // "ImageLibrary.AboutOpenVerse": "About Openverse",
  // "ImageLibrary.MoreInfo": "More info",
  // "ImageLibrary.OpenVerseDescription":
  //   "Openverse searches multiple public repositories for CC-licensed and public domain works.",
  "ImageLibrary.AboutPixabay": "About Pixabay",
  "ImageLibrary.ArtOfReadingDescription":
    "International Illustrations: Art of Reading 3.0 is a collection of over 11,000 images. The collection is designed for use in the preparation of a wide variety of literacy and educational materials, such as shellbooks, primers, news-sheets, posters, and other culturally appropriate materials. These images are black and white line drawings collected from SIL and national artists from around the world.",
  "ImageLibrary.ArtOfReadingNotReadyInstructions":
    "To get Art of Reading images, you need to:",
  "ImageLibrary.CannotReachSource":
    "Could not reach {0}. Check that this computer is connected to the internet.",
  "ImageLibrary.CollectionsOnThisComputer": "Collections on this Computer",
  "ImageLibrary.ComputerSeemsOffline":
    "This computer seems to be offline. Searching {0} needs an internet connection.",
  "ImageLibrary.Disclaimer":
    "These images are not from Bloom or SIL. This tool requests images suitable for general audiences. However, we cannot guarantee that all images will be inoffensive.",
  "ImageLibrary.DownloadArtOfReading":
    "Download and install the Art of Reading Installer",
  "ImageLibrary.ImageCount": "{0} images",
  "ImageLibrary.More": "More",
  "ImageLibrary.NoMatchesFound": "No matches found",
  "ImageLibrary.OnlineSources": "Online Sources",
  "ImageLibrary.OpenFile": "Open File...",
  "ImageLibrary.PasteApiKeyFromClipboard": "Paste API key from clipboard",
  "Copyright.IllustratorOrPhotographer": "Illustrator/Photographer",
  "ImageLibrary.PixabayOwnApiKeyInstructions":
    "This search normally uses Bloom's own API key. If you encounter problems, you have the option of searching Pixabay with your own API key:",
  "ImageLibrary.PixabayApiKeyLabel": "Pixabay API Key",
  "ImageLibrary.PixabayDescription":
    "Pixabay is a large collection of images that may be used for free without attribution.",
  "ImageLibrary.PixabayLogIn": "Log in to Pixabay",
  "ImageLibrary.PixabayOrIfLoggedIn": "{0} or, if already logged in, {1}",
  "ImageLibrary.PixabayGoToApiKeyPage": "go to the API key page",
  "ImageLibrary.PixabayFindKey":
    'Copy the API key shown on that page, next to "Your API key:"',
  "ImageLibrary.PixabayStep4": "Paste it below",
  "ImageLibrary.ProblemReachingSource":
    'There was a problem reaching {0}. If this continues, use the option under "More" on the right.',
  "ImageLibrary.PreviewTooLarge":
    "This image is too large to preview here, but you can still use it.",
  "ImageLibrary.PreviewUnavailable": "This image could not be previewed.",
  "ImageLibrary.QuitAndRerunBloom": "Quit and re-run Bloom",
  "ImageLibrary.Refresh": "Refresh",
  "ImageLibrary.Search": "Search",
  "ImageLibrary.Source": "Source",
  "ImageLibrary.SourceBusy": "{0} is busy. Trying again in {1} seconds…",
  "ImageLibrary.SourceStillBusy":
    "{0} is still busy. Please try again in a few minutes.",
  "ImageLibrary.ThisComputer": "This Computer",
  "ImageLibrary.UseThisImage": "Use this image",
};

/** Interpolate React elements into a localized template string containing {0}, {1}, … markers.
 *  Returns an array of React nodes suitable for rendering inside a JSX element. */
export function interpolateJsx(
  template: string,
  elements: React.ReactNode[]
): React.ReactNode[] {
  return template.split(/(\{[0-9]+\})/).map((part) => {
    const match = part.match(/^\{([0-9]+)\}$/);
    return match ? elements[parseInt(match[1], 10)] : part;
  });
}

/** Build a memoized l10n function from a translations dictionary. */
export function useL10nFromTranslations(
  translations: Record<string, string>
): L10nFunc {
  return useCallback(
    (id: string, english: string, p0?: string, p1?: string): string =>
      applyParams(translations[id] ?? english, p0, p1),
    [translations]
  );
}
