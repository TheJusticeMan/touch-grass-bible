import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Bench } from "tinybench";
import { BibleRuntime } from "./BibleRuntime";

const filePath = resolve(process.cwd(), "data/translations/KJV.json");
const runtime = BibleRuntime.fromLegacyJson("KJV", JSON.parse(readFileSync(filePath, "utf-8")));
const sampleSize = 5_000;
const inputs = Array.from({ length: sampleSize }, (_, index) => index / (sampleSize - 1));
let index = 0;

const bench = new Bench({ time: 500, warmupTime: 250 });

bench.add("reference-at-distance lookup", () => {
  const distance = inputs[index];
  index = (index + 1) % inputs.length;
  runtime.getReferenceAtDistance(distance);
});

bench.add("in-memory phrase search", () => {
  runtime.search("the Lord", 20);
});

await bench.run();
console.table(bench.table());
