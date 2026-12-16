import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import axios from "axios";
import { discoverSources } from "./discoverSources";
import { ISearchProvider } from "./search-providers/imageProvider";

const artOfReading = { name: "Art Of Reading", languages: ["en", "id", "fr"] };

// Makes the host's list of local collections arrive only when the test says so, the way a slow
// answer does in Bloom.
function holdCollectionsList(): (
  collections: { name: string; languages: string[] }[],
) => void {
  let answer: (value: unknown) => void = () => {};
  vi.spyOn(axios, "get").mockImplementation(
    () => new Promise((resolve) => (answer = resolve)),
  );
  return (collections) => answer({ data: { collections } });
}

function startDiscovery(options: {
  initialProviderId?: string;
  userHasChosen: () => boolean;
}) {
  const opened: ISearchProvider[] = [];
  const added: ISearchProvider[] = [];
  const finished = discoverSources({
    localCollectionsBaseUrl: "http://localhost:8089/bloom/api/imageGallery",
    gatewayBaseUrl: "http://localhost:8089/bloom/api/gateway",
    initialProviderId: options.initialProviderId,
    addSource: (provider) => added.push(provider),
    userHasChosen: options.userHasChosen,
    openOn: (provider) => opened.push(provider),
  });
  return { opened, added, finished };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("discoverSources", () => {
  it("opens on Pixabay once the local collections are listed, and does not offer Openverse", async () => {
    const answerCollectionsList = holdCollectionsList();
    const { opened, added, finished } = startDiscovery({
      userHasChosen: () => false,
    });

    expect(opened).toEqual([]);
    answerCollectionsList([artOfReading]);
    await finished;

    expect(added.map((p) => p.id)).toEqual(["pixabay", "art-of-reading"]);
    expect(opened.map((p) => p.id)).toEqual(["pixabay"]);
  });

  // A host that remembers the source the user last added a picture from may name one that the
  // gallery no longer offers, such as Openverse.
  it("opens on Pixabay when the host names a source that the gallery does not offer", async () => {
    const answerCollectionsList = holdCollectionsList();
    const { opened, finished } = startDiscovery({
      initialProviderId: "openverse",
      userHasChosen: () => false,
    });

    answerCollectionsList([artOfReading]);
    await finished;

    expect(opened.map((p) => p.id)).toEqual(["pixabay"]);
  });

  it("opens on the local collection that the host names", async () => {
    const answerCollectionsList = holdCollectionsList();
    const { opened, finished } = startDiscovery({
      initialProviderId: "art-of-reading",
      userHasChosen: () => false,
    });

    answerCollectionsList([artOfReading]);
    await finished;

    expect(opened.map((p) => p.id)).toEqual(["art-of-reading"]);
  });

  it("gives each local collection its own languages", async () => {
    const answerCollectionsList = holdCollectionsList();
    const { added, finished } = startDiscovery({ userHasChosen: () => false });

    answerCollectionsList([
      { name: "Afghan Children Read", languages: ["ps", "prs", "en"] },
      artOfReading,
    ]);
    await finished;

    expect(added.map((p) => [p.label, p.languages])).toEqual([
      ["Pixabay", undefined],
      ["Afghan Children Read", ["ps", "prs", "en"]],
      ["Art Of Reading", ["en", "id", "fr"]],
    ]);
  });

  // BL-17350: Open File's answer came back before the list of local collections, and the
  // gallery then opened on Openverse, which threw the picked file away.
  it("opens nothing when the user chose a file or a source while the collections were listed", async () => {
    const answerCollectionsList = holdCollectionsList();
    let userHasChosen = false;
    const { opened, finished } = startDiscovery({
      initialProviderId: "art-of-reading",
      userHasChosen: () => userHasChosen,
    });

    userHasChosen = true;
    answerCollectionsList([artOfReading]);
    await finished;

    expect(opened).toEqual([]);
  });
});
