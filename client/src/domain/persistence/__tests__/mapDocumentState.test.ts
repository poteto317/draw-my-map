import {
  mapDocumentOptionsForNewMap,
  mapDocumentOptionsFromState,
  nodeMapStateFromDocument,
  omitLearnFromMapDocument,
  omitTourFromMapDocument,
} from "@/domain/persistence/mapDocumentState";
import { createMapDocument, parseMapDocumentJson, serializeMapDocument } from "@/domain/persistence/mapDocumentCodec";
import type { MapDocumentV3 } from "@/types/mapDocument";
import { createTestNode } from "@/testing/createTestNode";
import {
  OPTIONAL_FIELDS_SAMPLE,
  OPTIONAL_FIELDS_SAMPLE_NODES,
} from "@/testing/mapDocumentOptionalFieldsSample";

const snapshot = {
  viewport: { offsetX: 0, offsetY: 0, scale: 1 },
  selectedNodeId: null,
  selectedNodeIds: [] as number[],
  focusRootId: null,
  collapsedNodeIds: [] as number[],
  resolutionMode: "all" as const,
  autoResolutionLevel: "all" as const,
};

describe("全部の任意項目", () => {
  const document: MapDocumentV3 = {
    version: 3,
    layoutMode: "auto",
    nodes: OPTIONAL_FIELDS_SAMPLE_NODES,
    ...OPTIONAL_FIELDS_SAMPLE,
  };

  it("document → state → options で全項目が残る", () => {
    const state = nodeMapStateFromDocument(document);
    expect(state).toStrictEqual({ layoutMode: "auto", nodes: OPTIONAL_FIELDS_SAMPLE_NODES, ...OPTIONAL_FIELDS_SAMPLE });
    expect(mapDocumentOptionsFromState(state)).toStrictEqual(OPTIONAL_FIELDS_SAMPLE);
  });

  it("書き出しと読み込みで全項目が残る", () => {
    const written = createMapDocument(OPTIONAL_FIELDS_SAMPLE_NODES, "auto", OPTIONAL_FIELDS_SAMPLE);
    expect(written).toEqual(document);
    expect(parseMapDocumentJson(serializeMapDocument(written))).toEqual({ ok: true, value: document });
  });

  it("無い項目と undefined の項目は、state にキーを作らない", () => {
    const state = nodeMapStateFromDocument({
      version: 3,
      layoutMode: "manual",
      nodes: OPTIONAL_FIELDS_SAMPLE_NODES,
      treeDirection: undefined,
      relations: [],
      tour: undefined,
    });
    expect(state).toStrictEqual({ layoutMode: "manual", nodes: OPTIONAL_FIELDS_SAMPLE_NODES, relations: [] });
  });
});

describe("mapDocumentState tour 投影", () => {
  const document: MapDocumentV3 = {
    version: 3,
    layoutMode: "manual",
    nodes: [createTestNode({ id: 1, parentId: null })],
    tour: {
      version: 1,
      title: "投影",
      steps: [{ id: "s1", snapshot, caption: "c" }],
    },
  };

  it("document↔state で tour が落ちない", () => {
    const state = nodeMapStateFromDocument(document);
    expect(state.tour).toEqual(document.tour);
    expect(mapDocumentOptionsFromState(state)).toEqual({ tour: document.tour });
  });

  it("新規マップ用 projection は tour を含めない", () => {
    const state = nodeMapStateFromDocument(document);
    expect(mapDocumentOptionsForNewMap(state)).not.toHaveProperty("tour");
  });

  it("omitTourFromMapDocument はシリアライズ JSON から tour を除く", () => {
    const stripped = omitTourFromMapDocument(document);
    expect(stripped.tour).toBeUndefined();
    expect(serializeMapDocument(stripped)).not.toContain("tour");
  });
});

describe("mapDocumentState learn 投影", () => {
  const document: MapDocumentV3 = {
    version: 3,
    layoutMode: "manual",
    nodes: [createTestNode({ id: 1, parentId: null })],
    learn: {
      version: 1,
      revealedNodeIds: [1],
      cards: [{
        id: "c1",
        prompt: "p",
        answer: "a",
        sourceNodeIds: [1],
      }],
    },
  };

  it("document↔state で learn が落ちない", () => {
    const state = nodeMapStateFromDocument(document);
    expect(state.learn).toEqual(document.learn);
    expect(mapDocumentOptionsFromState(state)).toEqual({ learn: document.learn });
  });

  it("新規マップ用 projection は learn を含めない", () => {
    const state = nodeMapStateFromDocument(document);
    expect(mapDocumentOptionsForNewMap(state)).not.toHaveProperty("learn");
  });

  it("omitLearnFromMapDocument はシリアライズ JSON から learn を除く", () => {
    const stripped = omitLearnFromMapDocument(document);
    expect(stripped.learn).toBeUndefined();
    expect(serializeMapDocument(stripped)).not.toContain("learn");
  });
});