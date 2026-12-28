// Web Worker: haalt een vak op, pakt het uit en stuurt de blokken door.
async function haal(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  const b = await r.arrayBuffer();
  const u = new Uint8Array(b);
  // Sommige servers pakken gzip zelf al uit.
  if (u[0] !== 0x1f || u[1] !== 0x8b) return b;
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// Deze blokken zijn als verschil met het vorige punt opgeslagen; het getal is de stapgrootte.
const VERSCHIL = { gp: 4, pp: 4, pu: 4, hp: 4, gi: 1, pi: 1, hi: 1 };
const SOORT = { int16: Int16Array, uint8: Uint8Array, uint32: Uint32Array };
onmessage = async ({ data: { id, url, vol } }) => {
  try {
    const b = await haal(url), n = new DataView(b).getUint32(0, true);
    const kop = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
    const uit = {}, mee = [];
    for (const [naam, [plek, lengte, soort]] of Object.entries(kop.blok)) {
      if (!vol && (naam[0] === 'g' || naam[0] === 'h' || naam === 'foto')) continue;
      const S = SOORT[soort], begin = 4 + n + plek;
      uit[naam] = new S(b.slice(begin, begin + lengte * S.BYTES_PER_ELEMENT));
      const w = VERSCHIL[naam], a = uit[naam];
      if (w) for (let i = w; i < a.length; i++) a[i] += a[i - w];
      if (naam === 'foto') { uit.foto = await createImageBitmap(new Blob([a], { type: 'image/jpeg' }), { imageOrientation: 'flipY' }); mee.push(uit.foto); } else mee.push(a.buffer);
    }
    delete kop.blok;
    postMessage({ id, kop, uit }, mee);
  } catch (e) { postMessage({ id, fout: String(e) }); }
};
