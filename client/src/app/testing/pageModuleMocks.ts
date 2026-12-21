import { createMockPixiModule } from "@/components/map/testing/mapStageTestRuntime";
import type { MeasureMapText } from "@/domain/imageExport/mapExportText";

// ページの結合テストで、jest.mock のファクトリの中から jest.requireActual で読むモックの中身。
// jest.mock は import より前へ巻き上げられるため、ファクトリからは requireActual で読んだものしか使えない。
// pixi.js のファクトリの評価中に読まれるので、@/app/page・pixi.js・pageTestHelpers をここから import しない。
//
// 使い方:
// jest.mock("pixi.js", () => (
//   jest.requireActual<typeof import("@/app/testing/pageModuleMocks")>("@/app/testing/pageModuleMocks")
//     .createPagePixiModuleMock()
// ));

// Pixi の標準形。Application の init を差し替える変種（折りたたみ・検索のテスト）は各ファイルに残す
export function createPagePixiModuleMock(): ReturnType<typeof createMockPixiModule> {
  return createMockPixiModule();
}

// jsdom は canvas の 2D context を持たないため、文字幅を「文字数×8px」として測る
export function createMapTextMeasurementModuleMock(): { createMapTextMeasurer: () => MeasureMapText } {
  return {
    createMapTextMeasurer: () => (text: string) => text.length * 8,
  };
}

// ローカルの jest.fn はモジュール評価後に初期化されるため、呼び出し時に取得する。
type GetMock = () => jest.Mock;

export function mapJsonDownloadOnly(getMock?: GetMock) {
  return {
    downloadMapJson: getMock
      ? (json: string, mapName: string) => getMock()(json, mapName)
      : jest.fn(),
  };
}

export function mapJsonDownload(getMock?: GetMock) {
  return {
    ...jest.requireActual("@/services/persistence/mapJsonDownload"),
    ...mapJsonDownloadOnly(getMock),
  };
}

export function illustrationGenerationOnly(getMock?: GetMock) {
  return {
    generateIllustrationThumbnail: getMock
      ? (label: string, options: { signal?: AbortSignal }) => getMock()(label, options)
      : jest.fn(),
  };
}

export function illustrationGeneration(getMock?: GetMock) {
  return {
    ...jest.requireActual("@/services/illustration/illustrationGeneration"),
    ...illustrationGenerationOnly(getMock),
  };
}

export function mapImageDownload(getMock?: GetMock) {
  return {
    downloadMapImage: getMock
      ? (blob: Blob, fileName: string) => getMock()(blob, fileName)
      : jest.fn(),
  };
}

export function mapPngRasterizer(getMock?: GetMock) {
  return {
    rasterizeMapSvgToPng: getMock
      ? (svg: string, width: number, height: number) => getMock()(svg, width, height)
      : jest.fn(),
  };
}
