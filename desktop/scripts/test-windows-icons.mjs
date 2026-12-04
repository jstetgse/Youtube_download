import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';

const [asset, ...executables] = process.argv.slice(2);
assert.ok(asset && executables.length, 'Provide the source ICO and packaged executables');
const icon = await readFile(asset);
const sha = bytes => createHash('sha256').update(Buffer.from(bytes)).digest('hex');
const pixels = item => sha(item.isRaw() ? item.bin : item.pixels);
const expected = new Map(Data.IconFile.from(icon).icons.map(item => [item.width || 256, pixels(item.data)]));
assert.deepEqual([...expected.keys()].sort((a, b) => a - b), [16, 24, 32, 48, 64, 128, 256]);

for (const executable of executables) {
  const entries = NtExecutableResource.from(NtExecutable.from(await readFile(executable))).entries;
  const groups = Resource.IconGroupEntry.fromEntries(entries);
  const matches = groups
    .filter(group => group.icons.length === expected.size)
    .some(group => group.getIconItemsFromEntries(entries).every((icon, i) =>
      pixels(icon) === expected.get(group.icons[i].width || 256)));
  assert.ok(matches, executable + ': branded ICO image group did not match');
  console.log(executable + ': branded PE icon verified at all seven sizes');
}
