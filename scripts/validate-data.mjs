import {createHash} from "node:crypto";
import {existsSync, readFileSync} from "node:fs";
import {join, resolve} from "node:path";

const MANIFEST_PATH = resolve("public/data/manifest.json");
const REGIONS_DIR = resolve("public/data/regions");

if (!existsSync(MANIFEST_PATH)) {
    console.error("Missing public/data/manifest.json");
    process.exit(1);
}

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
if (!Array.isArray(manifest.regions)) {
    console.error("manifest.regions must be an array");
    process.exit(1);
}

let hasErrors = false;
let totalRecords = 0;

for (const region of manifest.regions) {
    const fileName = region.dataUrl.replace("./regions/", "");
    const filePath = join(REGIONS_DIR, fileName);
    if (!existsSync(filePath)) {
        console.error(`[FAIL] Missing region file: ${filePath}`);
        hasErrors = true;
        continue;
    }
    const raw = readFileSync(filePath);
    if (region.sha256) {
        const actualHash = createHash("sha256").update(raw).digest("hex");
        if (actualHash !== region.sha256) {
            console.error(`[FAIL] ${region.id}: sha256 mismatch (expected ${region.sha256}, got ${actualHash})`);
            hasErrors = true;
        }
    }

    const records = JSON.parse(raw.toString("utf8"));
    if (!Array.isArray(records)) {
        console.error(`[FAIL] ${region.id}: expected JSON array`);
        hasErrors = true;
        continue;
    }
    if (records.length !== region.recordCount) {
        console.error(`[FAIL] ${region.id}: recordCount mismatch (manifest=${region.recordCount}, actual=${records.length})`);
        hasErrors = true;
    }

    let invalidCoords = 0;
    const ids = new Set();
    let dupIds = 0;
    for (const r of records) {
        if (!r.id || ids.has(r.id)) dupIds += 1;
        ids.add(r.id);
        const lat = r.location?.lat;
        const lon = r.location?.lon;
        if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
            invalidCoords += 1;
        }
    }
    if (invalidCoords > 0 || dupIds > 0) {
        console.error(`[FAIL] ${region.id}: invalidCoords=${invalidCoords}, dupIds=${dupIds}`);
        hasErrors = true;
    } else {
        console.log(`[OK] ${region.id}: ${records.length} records verified`);
    }
    totalRecords += records.length;
}

if (hasErrors) {
    process.exit(1);
}
console.log(`\nAll ${manifest.regions.length} regions (${totalRecords} records) passed data quality check.`);
