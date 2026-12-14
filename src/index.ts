export { default as ImageGallery } from "./App";
export type { IImageGalleryProps } from "./App";
export type {
  IImage,
  ISearchProvider,
  ISearchReport,
  ISearchResult,
} from "./search-providers/imageProvider";
export type { IProviderKeysV1 } from "../common/bloomMediaMetadata";
// BloomDesktop imports this table to check that its English XLF has a trans-unit,
// with the same English, for every ID that the gallery asks for.
export { ALL_GALLERY_STRINGS } from "./localization";
