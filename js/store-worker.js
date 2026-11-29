// Copies picked files into the browser's private file system (OPFS) so they
// survive restarts. Runs in a worker because Safari only allows fast file
// writes from here.

self.onmessage = async (e) => {
  const { id, op, dir, name, blob, from } = e.data;
  try {
    const root = await navigator.storage.getDirectory();
    if (op === 'write') {
      const d = await root.getDirectoryHandle(dir, { create: true });
      const fh = await d.getFileHandle(name, { create: true });
      const h = await fh.createSyncAccessHandle();
      try {
        h.truncate(0);
        const CHUNK = 4 << 20;
        let off = 0;
        while (off < blob.size) {
          const buf = new Uint8Array(await blob.slice(off, off + CHUNK).arrayBuffer());
          h.write(buf, { at: off });
          off += buf.length;
          self.postMessage({ id, progress: off / blob.size });
        }
        h.flush();
      } finally {
        h.close();
      }
    } else if (op === 'fetch') {
      // A download written as it arrives, so a large file is never held in memory.
      // A dropped connection carries on from where it stopped, a few times over.
      const d = await root.getDirectoryHandle(dir, { create: true });
      const fh = await d.getFileHandle(name, { create: true });
      const h = await fh.createSyncAccessHandle();
      try {
        h.truncate(0);
        let off = 0, total = from.size || 0, said = -1;
        for (let tries = 0; ;) {
          try {
            const res = await fetch(from.url, { headers: { ...from.headers, ...(off ? { Range: 'bytes=' + off + '-' } : {}) } });
            if (!res.ok || (off && res.status !== 206)) throw Object.assign(new Error(res.status === 404 ? 'The file is not shared' : res.status === 403 ? 'Google Drive refused the download (it may have been downloaded too often today)' : 'The download answered ' + res.status), { final: true });
            if (!total) total = Number(res.headers.get('Content-Length')) || 0;
            const reader = res.body.getReader();
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              h.write(value, { at: off });
              off += value.length;
              tries = 0;
              const pct = total ? Math.floor(off / total * 100) : 0;
              if (pct !== said) { said = pct; self.postMessage({ id, progress: total ? off / total : 0 }); }
            }
            if (!total || off >= total) break;
            throw new Error('The download stopped early');
          } catch (err) {
            if (err.final || ++tries > 4) throw err;
            await new Promise((r) => setTimeout(r, 1500 * tries));
          }
        }
        h.flush();
      } catch (err) {
        h.close();
        await d.removeEntry(name).catch(() => {});
        throw err;
      }
      h.close();
    } else if (op === 'remove' && name) {   // one file
      const d = await root.getDirectoryHandle(dir).catch(() => null);
      if (d) await d.removeEntry(name).catch(() => {});
    } else if (op === 'remove') {             // the book's whole folder
      await root.removeEntry(dir, { recursive: true }).catch(() => {});
    }
    self.postMessage({ id, done: true });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
