import { afterEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import { discoverSources } from "./discoverSources";
import { ISearchProvider } from "./search-providers/imageProvider";

// Makes the host's list of local collections arrive only when the test says so, the way a slow
// answer does in Bloom.
function holdCollectionsList(): (collections: string[]) => void {
  let answer: (value: unknown) => void = () => {};
  vi.spyOn(axios, "get").mockImplementation(
    () => new Promise((resolve) => (answer = resolve)),
  );
  return (collections) => answer({ data: { collections, languages: ["en"] } });
}

function startDiscovery(options: {
  initialProviderId?: string;
  userHasChosen: () => boolean;
}) {
  const opened: ISearchProvider[] = [];
  const added: ISearchProvider[] = [];
  const finished = discoverSources({
    localCollectionsBaseUrl: "http://localhost:8089/bloom/api/imageGallery",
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
    answerCollectionsList(["Art Of Reading"]);
    await finished;

    expect(added.map((p) => p.id)).toEqual(["pixabay", "art-of-reading"]);
    expect(opened.map((p) => p.id)).toEqual(["pixabay"]);
  });

  // A host that remembers the source the user last added a picture from may name Openverse,
  // which the gallery no longer offers.
  it("opens on Pixabay when the host names Openverse", async () => {
    const answerCollectionsList = holdCollectionsList();
    const { opened, added, finished } = startDiscovery({
      initialProviderId: "openverse",
      userHasChosen: () => false,
    });

    answerCollectionsList(["Art Of Reading"]);
    await finished;

    expect(added.map((p) => p.id)).not.toContain("openverse");
    expect(opened.map((p) => p.id)).toEqual(["pixabay"]);
  });

  it("opens on the local collection that the host names", async () => {
    const answerCollectionsList = holdCollectionsList();
    const { opened, finished } = startDiscovery({
      initialProviderId: "art-of-reading",
      userHasChosen: () => false,
    });

    answerCollectionsList(["Art Of Reading"]);
    await finished;

    expect(opened.map((p) => p.id)).toEqual(["art-of-reading"]);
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
    answerCollectionsList(["Art Of Reading"]);
    await finished;

    expect(opened).toEqual([]);
  });
});
