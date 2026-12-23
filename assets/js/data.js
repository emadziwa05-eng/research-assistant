// Loads the monitor data. On github.io it asks for the newest copy in the repository first,
// because the scheduled update does not always trigger a new page build.
const cache = new Map();
const host = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i);
const repo = location.pathname.split("/")[1];
const RAW = host && repo ? `https://raw.githubusercontent.com/${host[1]}/${repo}/main/data/` : null;

async function read(url, ms) {
  const response = await fetch(url, { signal: AbortSignal.timeout(ms), cache: "no-cache" });
  if (!response.ok) throw new Error(`error ${response.status}`);
  return response.json();
}

export function load(name) {
  if (!cache.has(name)) {
    const local = () => read(`data/${name}`, 20000);
    const job = RAW ? read(RAW + name, 7000).catch(local) : local();
    cache.set(name, job.catch(() => { cache.delete(name); throw new Error("The monitor data could not be loaded. Check your connection and reload."); }));
  }
  return cache.get(name);
}
