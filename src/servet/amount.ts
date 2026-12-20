/** Turkish ("24.108.437,50") and English ("24,108,437.50") number text → number, or null. */
export function parseAmount(s: string): number | null {
  let t = s.trim();
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) {
    neg = true;
    t = t.slice(1, -1);
  }
  t = t.replace(/TL|TRY|USD|EUR|[$€₺]|\s/gi, "");
  if (t.startsWith("-") || t.startsWith("−")) {
    neg = true;
    t = t.slice(1);
  } else if (t.endsWith("-") || t.endsWith("−")) {
    neg = true;
    t = t.slice(0, -1);
  }
  if (t.startsWith("+")) t = t.slice(1);
  if (!/^\d[\d.,]*$/.test(t)) return null;

  let norm: string;
  const seps: string[] = t.match(/[.,]/g) ?? [];
  if (seps.length === 0) {
    norm = t;
  } else if (seps.includes(".") && seps.includes(",")) {
    // last separator is the decimal one; the other must group the integer part in 3s
    const dec = t.lastIndexOf(".") > t.lastIndexOf(",") ? "." : ",";
    const grp = dec === "." ? "," : ".";
    const re = new RegExp(`^\\d{1,3}(?:\\${grp}\\d{3})+\\${dec}\\d+$`);
    if (!re.test(t)) return null;
    norm = t.split(grp).join("").replace(dec, ".");
  } else {
    const sep = seps[0] as string;
    if (seps.length > 1) {
      // repeated identical separator: strict thousands groups only
      if (!new RegExp(`^\\d{1,3}(?:\\${sep}\\d{3})+$`).test(t)) return null;
      norm = t.split(sep).join("");
    } else {
      const [head, tail] = t.split(sep);
      const thousands = tail.length === 3 && /^[1-9]\d{0,2}$/.test(head);
      norm = thousands ? head + tail : `${head}.${tail}`;
    }
  }
  const n = Number(norm);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}
