export const GUIDE_MARK = 'acs:model-guide';
export const AGREEMENT_MARK = 'acs:agreement';

export function blockMarkers(mark) {
  const literal = mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    start: new RegExp(`^<!-- ${literal} v1 sep=([0-2]) sha256:([0-9a-f]{64}) -->$`),
    end: `<!-- /${mark} -->`,
    unknownVersion: new RegExp(`${literal} v(?!1 )\\S*`),
  };
}

const leadIn = "This is a copy of the user's Claude Code instructions, kept in sync by Agent Config Studio. Where it names a Claude-only tool or slash command, use your own equivalent.";
const guide = blockMarkers(GUIDE_MARK);
const packMarker = /^<!-- (acs-pack:[^\s]+) (begin|end) -->$/;

export function spreadAgreement(source) {
  const kept = [];
  let open = null;
  let line = 0;
  for (const raw of source.split(/(?<=\n)/)) {
    line++;
    const content = raw.replace(/\r?\n$/, '');
    const pack = packMarker.exec(content);
    const start = guide.start.test(content) ? GUIDE_MARK : pack?.[2] === 'begin' ? pack[1] : null;
    const end = content === guide.end ? GUIDE_MARK : pack?.[2] === 'end' ? pack[1] : null;
    if (start) {
      if (open) return { error: `${open.mark} opened on line ${open.line} has no close before ${start} opens on line ${line}` };
      open = { mark: start, line };
    } else if (end) {
      if (open?.mark !== end) return { error: `${end} closes without a matching open on line ${line}` };
      open = null;
    } else if (!open) {
      if (content.includes(AGREEMENT_MARK) || content.includes(GUIDE_MARK) || content.includes('acs-pack:')) {
        return { error: `stray ACS marker syntax on line ${line}` };
      }
      kept.push(raw);
    }
  }
  if (open) return { error: `${open.mark} opened on line ${open.line} has no close` };
  return { body: `${leadIn}\n\n${kept.join('')}` };
}

export function largestSections(body) {
  const lines = body.split(/(?<=\n)/);
  const headings = [];
  let offset = 0;
  let fence = null;
  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
    } else if (!fence) {
      const h = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*(?:[ \t]+#+[ \t]*)?\r?\n?$/.exec(line);
      if (h) headings.push({ level: h[1].length, heading: h[2], offset });
    }
    offset += Buffer.byteLength(line);
  }
  const shallowest = (all) => all.reduce((level, h) => Math.min(level, h.level), Infinity);
  const topLevel = shallowest(headings);
  const top = headings.filter((h) => h.level === topLevel);
  // A single H1 with subheadings is the document title.
  const subsections = headings.filter((h) => h.level > 1);
  const subLevel = shallowest(subsections);
  const sections = topLevel === 1 && top.length === 1 && subsections.length
    ? subsections.filter((h) => h.level === subLevel) : top;
  return sections.map(({ heading, offset: start }, i) => ({
    heading,
    bytes: (sections[i + 1]?.offset ?? offset) - start,
  })).sort((a, b) => b.bytes - a.bytes).slice(0, 3);
}
