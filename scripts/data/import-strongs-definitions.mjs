#!/usr/bin/env node
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const outputPath = resolve("data/strongs-definitions.json");
const sources = [
  { prefix: "H", module: "StrongsHebrew" },
  { prefix: "G", module: "StrongsGreek" },
];

function decodeEntities(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_match, number) => String.fromCodePoint(Number(number)))
    .replace(/&#x([\da-f]+);/gi, (_match, number) => String.fromCodePoint(parseInt(number, 16)));
}

function cleanMarkup(value) {
  return decodeEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .trim();
}

function innerTags(body, tag) {
  const openingTag = `<${tag}`;
  const closingTag = `</${tag}>`;
  const matches = [];
  let offset = 0;
  while (offset < body.length) {
    const opening = body.indexOf(openingTag, offset);
    if (opening < 0) break;
    const attributesStart = opening + openingTag.length;
    const contentStart = body.indexOf(">", attributesStart);
    if (contentStart < 0) break;
    const closing = body.indexOf(closingTag, contentStart + 1);
    if (closing < 0) break;
    matches.push({
      attributes: body.slice(attributesStart, contentStart),
      content: body.slice(contentStart + 1, closing),
    });
    offset = closing + closingTag.length;
  }
  return matches;
}

function parseRecord(prefix, key, body) {
  const orthography = innerTags(body, "orth");
  const transliterations = orthography
    .filter(({ attributes }) => /type="trans"/.test(attributes))
    .map(({ content }) => cleanMarkup(content));
  const pronunciations = innerTags(body, "pron").map(({ content }) => cleanMarkup(content));
  const definitions = innerTags(body, "def").map(({ content }) => cleanMarkup(content));
  const definition = [...new Set(definitions.filter(Boolean))].join(" ");
  if (!definition) return undefined;

  return {
    number: `${prefix}${Number(key)}`,
    lemma: cleanMarkup(orthography[0]?.content ?? ""),
    transliteration: [...new Set(transliterations.filter(Boolean))].join("; "),
    pronunciation: [...new Set(pronunciations.filter(Boolean))].join("; "),
    definition,
  };
}

async function readModule({ prefix, module }) {
  console.log(`Exporting ${module} from the installed CrossWire module...`);
  const { stdout } = await execFileAsync("mod2imp", [module], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  const chunks = stdout.split(/^\$\$\$(\d+)\s*$/m);
  const records = [];
  for (let index = 1; index < chunks.length; index += 2) {
    const record = parseRecord(prefix, chunks[index], chunks[index + 1] ?? "");
    if (record) records.push(record);
  }
  console.log(`${module}: parsed ${records.length} definition records.`);
  return records;
}

const recordsByNumber = new Map();
for (const source of sources) {
  for (const record of await readModule(source)) recordsByNumber.set(record.number, record);
}
const definitions = [...recordsByNumber.values()].sort((left, right) => {
  const prefixOrder = left.number[0] === right.number[0] ? 0 : left.number[0] === "H" ? -1 : 1;
  return prefixOrder || Number(left.number.slice(1)) - Number(right.number.slice(1));
});
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(definitions)}\n`);
console.log(`Wrote ${definitions.length} entries -> ${outputPath}`);
