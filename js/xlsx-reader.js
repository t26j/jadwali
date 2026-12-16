/*
 * قارئ XLSX خفيف بلا مكتبات خارجية (ملف XLSX = ZIP + XML).
 * يعمل في المتصفح وفي Node 18+ عبر DecompressionStream.
 * يعيد: [{ name, rows: [[cell,...],...] }]
 * ملاحظة: صيغة XLS القديمة (BIFF) غير مدعومة — يُطلب حفظها بصيغة XLSX.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JadwaliXlsx = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const td = new TextDecoder('utf-8');

  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unzip(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('not-zip');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true);
      const elen = dv.getUint16(p + 30, true);
      const clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nlen));
      files[name] = { method, csize, off };
      p += 46 + nlen + elen + clen;
    }
    async function read(name) {
      const f = files[name];
      if (!f) return null;
      const lnlen = dv.getUint16(f.off + 26, true);
      const lelen = dv.getUint16(f.off + 28, true);
      const start = f.off + 30 + lnlen + lelen;
      const raw = u8.subarray(start, start + f.csize);
      if (f.method === 0) return raw;
      if (f.method === 8) return inflateRaw(raw);
      throw new Error('zip-method');
    }
    return { names: Object.keys(files), read };
  }

  function xmlText(s) {
    return s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&amp;/g, '&');
  }

  function colIndex(ref) {
    const m = /^([A-Z]+)/.exec(ref);
    let n = 0;
    for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  function parseShared(xml) {
    const out = [];
    const re = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = re.exec(xml))) {
      let t = '';
      const tr = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let x;
      while ((x = tr.exec(m[1]))) t += x[1];
      out.push(xmlText(t));
    }
    return out;
  }

  function parseSheet(xml, shared) {
    const rows = [];
    const rowRe = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;
    let rm;
    let rowNo = 0;
    while ((rm = rowRe.exec(xml))) {
      const rn = /\br="(\d+)"/.exec(rm[0].slice(0, rm[0].indexOf('>') + 1));
      const idx = rn ? +rn[1] - 1 : rowNo;
      rowNo = idx + 1;
      const row = [];
      if (rm[1]) {
        const cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
        let cm;
        let ci = 0;
        while ((cm = cRe.exec(rm[1]))) {
          const attrs = cm[1];
          const ref = /\br="([A-Z]+\d+)"/.exec(attrs);
          const col = ref ? colIndex(ref[1]) : ci;
          ci = col + 1;
          const type = (/\bt="(\w+)"/.exec(attrs) || [])[1];
          const body = cm[2] || '';
          let val = '';
          if (type === 'inlineStr') {
            const tr = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
            let x;
            while ((x = tr.exec(body))) val += xmlText(x[1]);
          } else {
            const v = /<v>([\s\S]*?)<\/v>/.exec(body);
            if (v) val = type === 's' ? shared[+v[1]] || '' : xmlText(v[1]);
          }
          row[col] = val;
        }
      }
      rows[idx] = row;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return rows;
  }

  async function readXlsx(buf) {
    const zip = await unzip(buf);
    const wbBytes = await zip.read('xl/workbook.xml');
    if (!wbBytes) throw new Error('not-xlsx');
    const wb = td.decode(wbBytes);
    const relsBytes = await zip.read('xl/_rels/workbook.xml.rels');
    const rels = {};
    if (relsBytes) {
      const rr = /<Relationship\b([^>]*)\/?>/g;
      let m;
      const rtxt = td.decode(relsBytes);
      while ((m = rr.exec(rtxt))) {
        const id = /\bId="([^"]+)"/.exec(m[1]);
        const tg = /\bTarget="([^"]+)"/.exec(m[1]);
        if (id && tg) rels[id[1]] = tg[1];
      }
    }
    const ssBytes = await zip.read('xl/sharedStrings.xml');
    const shared = ssBytes ? parseShared(td.decode(ssBytes)) : [];
    const sheets = [];
    const sr = /<sheet\b([^>]*)\/?>/g;
    let m;
    let n = 0;
    while ((m = sr.exec(wb))) {
      n++;
      const name = xmlText((/\bname="([^"]*)"/.exec(m[1]) || [])[1] || 'Sheet' + n);
      const rid = (/\br:id="([^"]+)"/.exec(m[1]) || [])[1];
      let target = rels[rid] || 'worksheets/sheet' + n + '.xml';
      target = target.replace(/^\//, '');
      const path = target.startsWith('xl/') ? target : 'xl/' + target;
      const bytes = await zip.read(path);
      if (!bytes) continue;
      sheets.push({ name, rows: parseSheet(td.decode(bytes), shared) });
    }
    return sheets;
  }

  return { readXlsx };
});
