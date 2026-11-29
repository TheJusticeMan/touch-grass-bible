import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Bench } from "tinybench";
import { VerseRef, type bibleData } from "./VerseRef";

const loadKJV = (): bibleData => {
  const filePath = resolve(process.cwd(), "data/translations/KJV.json");
  return JSON.parse(readFileSync(filePath, "utf-8")) as bibleData;
};

const sampleSize = 5_000;
const inputs = Array.from({ length: sampleSize }, (_, index) => index / (sampleSize - 1));
let index = 0;

VerseRef.bibleTranslations.KJV = loadKJV();
VerseRef.defaultTranslation = "KJV";

// Prime caches so the benchmark captures steady-state lookup performance.
VerseRef.distance(0.5);

const bench = new Bench({ time: 500, warmupTime: 250 });

bench.add("distance steady-state lookup", () => {
  const distance = inputs[index];
  index = (index + 1) % inputs.length;
  VerseRef.distance(distance);
});

bench.add("distance edge values", () => {
  VerseRef.distance(-1);
  VerseRef.distance(0);
  VerseRef.distance(1);
  VerseRef.distance(2);
});

await bench.run();
console.table(bench.table());
