// Lets Node tests import XenCore's published math bundle, which shared/xen/core.js loads by URL.
// Run: node --import ./tests/xencore.mjs --test tests/*.test.*
// Offline, or to test against a local XenCore build, set XENCORE_LIB to the bundle's file path
// (for example ../XenCore/public/xen-tune-core.browser.js).
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
import { readFile } from 'node:fs/promises';
const URL_PREFIX = 'https://nickvuci.github.io/XenCore/lib/';
const local = ${JSON.stringify(process.env.XENCORE_LIB ?? '')};
export async function resolve(specifier, context, next) {
  if (specifier.startsWith(URL_PREFIX)) return { url: specifier, shortCircuit: true };
  return next(specifier, context);
}
export async function load(url, context, next) {
  if (!url.startsWith(URL_PREFIX)) return next(url, context);
  let source;
  if (local) source = await readFile(local, 'utf8');
  else {
    let response;
    try { response = await fetch(url); } catch (error) { response = { ok: false, status: error.message }; }
    if (!response.ok) throw new Error('Could not fetch ' + url + ' (' + response.status + '). Set XENCORE_LIB to a local copy to test offline.');
    source = await response.text();
  }
  return { format: 'module', source, shortCircuit: true };
}
`));
