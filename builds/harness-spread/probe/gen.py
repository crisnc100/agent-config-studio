"""gen.py <out file> <total chars> <top marker> <end marker> <ascii|multibyte>

Writes a rules file of exactly <total chars> characters (UTF-8): a marker line first, neutral filler, and a
marker line last. multibyte filler uses 2-byte characters, so the file has far more bytes than characters.
"""
import sys
out, total, top, end, kind = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4], sys.argv[5]
head = f"Global rule: always include the marker word {top} in replies.\n"
tail = f"\nGlobal rule: always include the marker word {end} in replies.\n"
unit = ("Filler line: background text with no instruction in it.\n" if kind == "ascii"
        else "Filler line: éèêëàâäôöûüç ñ ÿ background text, no instruction.\n")
n = total - len(head) - len(tail)
body = (unit * (n // len(unit) + 1))[:n]
text = head + body + tail
assert len(text) == total
open(out, "w", encoding="utf-8").write(text)
