import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createSampleMatch } from '../src/simulator/sampleMatch.js';

export { createSampleMatch };

async function main() {
  const output = resolve(process.argv[2] ?? 'samples/sample-match.json');
  const seed = process.argv[3] ? Number(process.argv[3]) : undefined;
  const sample = createSampleMatch(seed);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(sample, null, 2)}\n`, { flag: 'wx' });
  console.log(`Created ${output} with ${sample.deliveries.length} deliveries and template commentary.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error('Sample generation failed:', error.message);
    process.exitCode = 1;
  });
}
