import { van } from "@touchgrass/framework";
import { VerseRef } from "src/models/VerseRef";
import { describe, expect, test } from "vitest";
import { BibleMapView } from "./BibleMapView";

type TestMapPoint = {
  book: string;
  chapter: number;
  x: number;
  y: number;
  cluster: number;
};

type TestHitArea = {
  key: string;
  d: string;
  sectionTitle: string;
  point: TestMapPoint;
  isActive: boolean;
};

type TestChapterLabel = {
  key: string;
  labelText: string;
  x: number;
  y: number;
  dy: number;
  isActive: boolean;
};

type TestDot = {
  cluster: number;
  fill: string;
  stroke: string;
  cx: number;
  cy: number;
  r: number;
};

type BibleMapViewTestSurface = {
  points: TestMapPoint[];
  currentXScale: ((value: number) => number) | null;
  currentYScale: ((value: number) => number) | null;
  currentZoomScale: number;
  lastActiveVerseKey: string;
  hitAreasState: { val: TestHitArea[] };
  chapterLabelsState: { val: TestChapterLabel[] };
  updateActiveChapterHighlight(): void;
  buildDotClusterPaths(
    points: TestMapPoint[],
    xScale: (value: number) => number,
    yScale: (value: number) => number,
    radius: number,
  ): TestDot[];
};

function accessTestSurface(view: BibleMapView): BibleMapViewTestSurface {
  return view as unknown as BibleMapViewTestSurface;
}

describe("BibleMapView interaction updates", () => {
  test("does not rebuild hit area and label arrays when the active verse is unchanged", () => {
    const plugin = {
      app: {
        verseState: van.state(new VerseRef("Genesis", 1, 1)),
        console: { error: () => {} },
      },
    } as unknown as ConstructorParameters<typeof BibleMapView>[0];

    const view = accessTestSurface(new BibleMapView(plugin));
    const point = { book: "Genesis", chapter: 1, x: 10, y: 20, cluster: 1 };
    const hitAreas: TestHitArea[] = [
      {
        key: "GENESIS:1",
        d: "M0 0L10 10",
        sectionTitle: "Genesis 1",
        point,
        isActive: true,
      },
    ];
    const labels: TestChapterLabel[] = [
      {
        key: "GENESIS:1",
        labelText: "Gen 1",
        x: 10,
        y: 20,
        dy: -3,
        isActive: true,
      },
    ];

    view.points = [point];
    view.currentXScale = value => value;
    view.currentYScale = value => value;
    view.currentZoomScale = 1;
    view.lastActiveVerseKey = "GENESIS:1";
    view.hitAreasState.val = hitAreas;
    view.chapterLabelsState.val = labels;

    view.updateActiveChapterHighlight();

    expect(view.hitAreasState.val).toBe(hitAreas);
    expect(view.chapterLabelsState.val).toBe(labels);
  });

  test("buildDotClusterPaths produces explicit circle geometry", () => {
    const plugin = {} as ConstructorParameters<typeof BibleMapView>[0];
    const view = accessTestSurface(new BibleMapView(plugin));
    const points: TestMapPoint[] = [
      { book: "GENESIS", chapter: 1, x: 10, y: 20, cluster: 2 },
      { book: "EXODUS", chapter: 2, x: 15, y: 25, cluster: 2 },
    ];

    const dots = view.buildDotClusterPaths(
      points,
      x => x * 5,
      y => y * 6,
      3,
    );

    expect(dots).toHaveLength(2);
    expect(dots[0]).toMatchObject({
      cluster: 2,
      fill: expect.stringMatching(/^hsl\(/),
      stroke: expect.stringMatching(/^hsl\(/),
      cx: 50,
      cy: 120,
      r: 3,
    });
    expect(dots[0]).not.toHaveProperty("d");
  });
});
