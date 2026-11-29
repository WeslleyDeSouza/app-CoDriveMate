// Fetches the Swiss traffic situations (ASTRA, DATEX II over SOAP) from
// opentransportdata.swiss and prints what the answer contains.
//
//   OTD_TOKEN=<token> node tools/swiss-traffic-probe.mjs [--samples 5]
//     [--near 8.54,47.37] [--radius 5]   only what lies within so many km of the place
//     [--points tmp/tmc/POINTS.DAT]      TMC location table, gives the codes a coordinate
//     [--since 5]                        only what changed in the last minutes (If-Modified-Since)
//   PowerShell: $env:OTD_TOKEN = '<token>'; node tools/swiss-traffic-probe.mjs
//
// The token comes from api-manager.opentransportdata.swiss and is never written
// to a file. The raw answer is saved to tmp/swiss-traffic.xml (ignored by git).
// The location table (POINTS.DAT, in the LTEF folder of the ZIP) is at
// data.opentransportdata.swiss/dataset/rds-tmc.

import { mkdir, readFile, writeFile } from 'node:fs/promises';

const URL = 'https://api.opentransportdata.swiss/TDP/Soap_Datex2/TrafficSituations/Pull';
const SOAP_ACTION = 'http://opentransportdata.swiss/TDP/Soap_Datex2/Pull/v1/pullTrafficMessages';
const OUT = 'tmp/swiss-traffic.xml';

const REQUEST = `<?xml version="1.0" encoding="UTF-8"?>
<SOAP-ENV:Envelope xmlns:SOAP-ENV="http://schemas.xmlsoap.org/soap/envelope/" xmlns:dx223="http://datex2.eu/schema/2/2_0">
<SOAP-ENV:Header/>
<SOAP-ENV:Body>
<dx223:d2LogicalModel modelBaseVersion="2">
<dx223:exchange><dx223:supplierIdentification><dx223:country>ch</dx223:country><dx223:nationalIdentifier>FEDRO</dx223:nationalIdentifier></dx223:supplierIdentification></dx223:exchange>
</dx223:d2LogicalModel>
</SOAP-ENV:Body>
</SOAP-ENV:Envelope>`;

const arg = (name, fallback) => {
  const at = process.argv.indexOf('--' + name);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const samples = Number(arg('samples', 5));
const near = arg('near', '')
  .split(',')
  .map(Number)
  .filter((value) => !Number.isNaN(value));
const radiusKm = Number(arg('radius', 0));
const since = Number(arg('since', 0));
const pointsFile = arg('points', '');

const token = process.env.OTD_TOKEN;
if (!token) {
  console.error('Set OTD_TOKEN to the token from api-manager.opentransportdata.swiss.');
  process.exit(1);
}

/** TMC location code -> [lon, lat]; the table stores degrees times 100 000. */
const points = new Map();
if (pointsFile) {
  const [head, ...lines] = (await readFile(pointsFile, 'utf8')).split('\n');
  const columns = head.trim().split(';');
  const [lcd, x, y] = ['LCD', 'XCOORD', 'YCOORD'].map((name) => columns.indexOf(name));
  for (const line of lines) {
    const cells = line.split(';');
    if (cells[x]) points.set(Number(cells[lcd]), [Number(cells[x]) / 1e5, Number(cells[y]) / 1e5]);
  }
  console.log(`location table: ${points.size} points`);
}

const started = Date.now();
const response = await fetch(URL, {
  method: 'POST',
  headers: {
    Authorization: 'Bearer ' + token,
    'Content-Type': 'text/xml; charset=utf-8',
    SOAPAction: SOAP_ACTION,
    ...(since ? { 'If-Modified-Since': new Date(Date.now() - since * 60_000).toUTCString() } : {}),
  },
  body: REQUEST,
});
const xml = await response.text();
await mkdir('tmp', { recursive: true });
await writeFile(OUT, xml);

const header = (name) => response.headers.get(name) ?? '-';
console.log(`HTTP ${response.status} in ${Date.now() - started} ms`);
console.log(`size ${(xml.length / 1e6).toFixed(2)} MB (transfer: ${header('content-encoding')})`);
console.log(`quota ${header('x-quota-remaining')}/${header('x-quota-limit')}`);
console.log(`rate ${header('x-ratelimit-remaining')}/${header('x-ratelimit-limit')}`);
console.log(`saved to ${OUT}`);
console.log('');
if (!response.ok) {
  console.error(xml.slice(0, 1000));
  process.exit(1);
}

// ---- reading the answer -------------------------------------------------

const tag = (name) => new RegExp(`<dx223:${name}[ >][^>]*>([^<]*)<`);
const one = (text, name) => tag(name).exec(text)?.[1] ?? null;
const blocks = (text, name) => text.split(new RegExp(`(?=<dx223:${name} )`)).slice(1);
const decode = (text) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t\r\n]+/g, ' ')
    .trim();

/** The text for the public in one language, null if there is none. */
function comment(record, lang) {
  const text = /<dx223:generalPublicComment[ >].*?<[/]dx223:generalPublicComment>/s.exec(record)?.[0];
  const value = text && new RegExp(`lang="${lang}[^"]*">([^<]*)<`).exec(text)?.[1];
  return value ? decode(value) : null;
}

function metres([lon1, lat1], [lon2, lat2]) {
  const rad = Math.PI / 180;
  const x = (lon2 - lon1) * rad * Math.cos(((lat1 + lat2) / 2) * rad);
  const y = (lat2 - lat1) * rad;
  return Math.hypot(x, y) * 6_371_000;
}

const records = blocks(xml, 'situation').flatMap((situation) => {
  const urgency = one(situation, 'urgency');
  return blocks(situation, 'situationRecord').map((record) => {
    const lat = one(record, 'latitude');
    const lon = one(record, 'longitude');
    const type = /xsi:type="dx223:([A-Za-z]+)"/.exec(record)?.[1] ?? '?';
    const subtype = /<dx223:[A-Za-z]+Type xsi:type="dx223:(?!Tpeg)[A-Za-z0-9]+Enum">([A-Za-z]+)</.exec(
      record.replace(/<dx223:(cause|comment)Type.*?</g, ''),
    );
    const tmc = [...record.matchAll(/<dx223:specificLocation[^>]*>([0-9]+)</g)].map((match) =>
      Number(match[1]),
    );
    const ends = tmc.map((code) => points.get(code)).filter(Boolean);
    return {
      id: /id="([^"]+)"/.exec(record)?.[1] ?? '?',
      type,
      subtype: subtype ? subtype[1] : null,
      urgency,
      status: one(record, 'validityStatus'),
      start: one(record, 'overallStartTime'),
      end: one(record, 'overallEndTime') ?? one(record, 'endOfPeriod'),
      exact: Boolean(lat && lon),
      at: lat && lon ? [Number(lon), Number(lat)] : (ends[0] ?? null),
      to: ends[1] ?? null,
      tmc,
      tmcTable: [one(record, 'alertCLocationTableNumber'), one(record, 'alertCLocationTableVersion')]
        .filter(Boolean)
        .join(' v'),
      place: decode(/<dx223:descriptor[ >].*?lang="de[^"]*">([^<]*)</s.exec(record)?.[1] ?? ''),
      text: comment(record, 'de'),
      languages: [...new Set([...record.matchAll(/lang="([a-z]{2})-/g)].map((m) => m[1]))],
    };
  });
});

const count = (items, key) => {
  const result = {};
  for (const item of items) {
    const value = key(item) ?? '-';
    result[value] = (result[value] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(result).sort((a, b) => b[1] - a[1]));
};
const title = (text) => {
  console.log('');
  console.log(text);
};

const located = records.filter(({ at }) => at);
const unknownCodes = new Set(records.flatMap((r) => r.tmc).filter((code) => !points.has(code)));
const now = new Date().toISOString();
const current = records.filter(({ start, end }) => (!start || start <= now) && (!end || end >= now));

console.log(`publication time: ${one(xml, 'publicationTime')}`);
console.log(`situations: ${blocks(xml, 'situation').length}, records: ${records.length}`);
console.log(`valid right now (by start/end): ${current.length}`);
console.log(`with coordinates in the answer: ${records.filter((r) => r.exact).length}`);
console.log(`with TMC location codes only: ${records.filter((r) => !r.exact && r.tmc.length).length}`);
console.log(`placed (coordinates or code found in the table): ${located.length}`);
console.log(`not placed: ${records.length - located.length}`);
if (points.size) console.log(`codes missing in the table: ${unknownCodes.size}`);
console.log(`with a German text: ${records.filter((r) => r.text).length}`);
title('TMC tables:');
console.log(count(records.filter((r) => r.tmcTable), (r) => r.tmcTable));
title('record types (all):');
console.log(count(records, (r) => r.type));
title('record types (placed):');
console.log(count(located, (r) => r.type));
title('subtypes:');
console.log(count(records, (r) => `${r.type}/${r.subtype}`));
title('urgency:');
console.log(count(records, (r) => r.urgency));
title('validity status:');
console.log(count(records, (r) => r.status));
title('languages:');
console.log(count(records, (r) => r.languages.join(',')));

const show = (name, list) => {
  title(`=== ${name} ===`);
  for (const record of list.slice(0, samples)) console.log(JSON.stringify(record));
};
show('samples with coordinates', records.filter((r) => r.exact));
show('samples with TMC codes only', records.filter((r) => !r.exact && r.tmc.length && r.text));
show('accidents', records.filter((r) => r.type === 'Accident'));
show('urgent', records.filter((r) => r.urgency !== 'normalUrgency'));

if (near.length === 2) {
  const km = ({ at, to }) => Math.min(metres(near, at), to ? metres(near, to) : Infinity) / 1000;
  const around = located
    .map((record) => ({ km: +km(record).toFixed(1), ...record }))
    .filter((record) => !radiusKm || record.km <= radiusKm)
    .sort((a, b) => a.km - b.km);
  if (radiusKm) title(`within ${radiusKm} km of ${near.join(',')}: ${around.length} records`);
  show(`nearest to ${near.join(',')}`, around);
}
