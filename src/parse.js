// Turns Markdown or HTML into { title, description, h1s, images, blocks }.
// A block is { text, line, reviewed, heading }. Claim ids come from <!-- claim: id -->.
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
  const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : m;
});
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? decode(m[1] ?? m[2] ?? m[3]) : null;
};

function builder() {
  const doc = { title: '', description: '', h1s: [], images: [], blocks: [], claims: [] };
  let buf = [], start = 0, reviewed = false;
  return {
    doc,
    add(text, line) {
      if (!buf.length) { if (!text.trim()) return; start = line; }
      buf.push(text);
    },
    comment(body, line) {
      const claim = body.match(/^\s*claim:\s*([\w.-]+)\s*$/i);
      if (claim) doc.claims.push({ id: claim[1], line });
      if (/^\s*reviewed-by:\s*\S/i.test(body)) reviewed = true;
    },
    // A reviewer tag covers the block it sits in, or the next block if it stands alone.
    flush(heading = 0) {
      const text = decode(buf.join('')).replace(/\s+/g, ' ').trim();
      buf = [];
      if (!text) return;
      doc.blocks.push({ text, line: start, reviewed, heading });
      if (heading === 1) doc.h1s.push(text);
      reviewed = false;
    },
  };
}

function parseHtml(src) {
  const b = builder();
  const { doc } = b;
  let line = 1, skip = null, inTitle = false, heading = 0;
  for (const [tok] of src.matchAll(/<!--[\s\S]*?-->|<\/?[a-z!](?:"[^"]*"|'[^']*'|[^'">])*>|[^<]+|</gi)) {
    const tag = tok.match(/^<(\/?)([a-z][\w-]*)/i);
    if (tok.startsWith('<!--')) b.comment(tok.slice(4, -3), line);
    else if (tag) {
      const closing = tag[1] === '/', name = tag[2].toLowerCase();
      if (skip) { if (closing && name === skip) skip = null; }
      else if (!closing && /^(script|style|nav|footer|template)$/.test(name)) skip = name;
      else if (name === 'title') inTitle = !closing;
      else if (name === 'meta' && attr(tok, 'name')?.toLowerCase() === 'description') doc.description = attr(tok, 'content') ?? '';
      else if (name === 'img') doc.images.push({ alt: attr(tok, 'alt'), line, decorativeOk: true });
      else if (/^(h[1-6]|p|div|li|ul|ol|br|tr|table|section|article|blockquote|header|main|body)$/.test(name)) {
        b.flush(heading);
        heading = !closing && /^h\d$/.test(name) ? Number(name[1]) : 0;
      }
    } else if (!skip && !tok.startsWith('<!')) {
      if (inTitle) doc.title = decode(tok).trim();
      else b.add(tok, line);
    }
    line += tok.split('\n').length - 1;
  }
  b.flush(heading);
  return doc;
}

function parseMarkdown(src) {
  const b = builder();
  const { doc } = b;
  const front = src.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (front) {
    for (const row of front[1].split('\n')) {
      const m = row.match(/^(title|description):\s*(.*)$/);
      if (m) doc[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, '$2');
    }
    src = '\n'.repeat(front[0].split('\n').length - 1) + src.slice(front[0].length);
  }
  let fence = null, inComment = '';
  src.split('\n').forEach((raw, i) => {
    const line = i + 1;
    const mark = raw.match(/^\s*(```|~~~)/);
    if (fence) { if (mark?.[1] === fence) fence = null; return; }
    if (mark && !inComment) { b.flush(); fence = mark[1]; return; }
    // "<!--" inside inline code is text, and a "*" bullet is a list item like "-".
    let text = inComment + raw.replace(/`[^`]*`/g, (code) => code.replace(/<!--/g, '&lt;!--')).replace(/^(\s*)\*(\s)/, '$1-$2');
    inComment = '';
    // Close the previous block first, so a reviewer tag on this line cannot cover it.
    if (/^\s*([-+]|\d+[.)])\s|^\s*\||^\s{0,3}#{1,6}\s/.test(text)) b.flush();
    text = text.replace(/<!--([\s\S]*?)-->/g, (_, body) => { b.comment(body, line); return ''; });
    const open = text.indexOf('<!--');
    if (open >= 0) { inComment = text.slice(open) + ' '; text = text.slice(0, open); }
    if (!text.trim()) { if (!raw.includes('<!--') && !raw.includes('-->')) b.flush(); return; }
    for (const img of text.matchAll(/!\[([^\]]*)\]\([^)]*\)/g)) doc.images.push({ alt: img[1], line });
    for (const img of text.matchAll(/<img\b[^>]*>/gi)) doc.images.push({ alt: attr(img[0], 'alt'), line, decorativeOk: true });
    text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<\/?[a-z][^>]*>/gi, '').replace(/[*`]|~~|\b_|_\b/g, '');
    const heading = text.match(/^\s{0,3}(#{1,6})\s+(.*?)[\s#]*$/);
    if (heading) { b.flush(); b.add(heading[2], line); b.flush(heading[1].length); return; }
    if (/^\s*([-+]|\d+[.)])\s|^\s*\|/.test(text)) b.flush();
    b.add(text.replace(/^\s*(>\s*|[-+]\s+|\d+[.)]\s+)/, '') + ' ', line);
  });
  b.flush();
  return doc;
}

export function parse(source, path = '') {
  const src = source.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  return /\.html?$/i.test(path) ? parseHtml(src) : parseMarkdown(src);
}
