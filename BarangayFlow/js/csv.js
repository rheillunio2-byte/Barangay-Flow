// Builds CSV text for downloads.
// Spreadsheet programs run cells that start with = + - @ as formulas, so a
// resident named "=HYPERLINK(...)" could attack whoever opens the export.
// Those cells get a leading apostrophe so they stay plain text.

function cell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  if (/[",\r\n]/.test(text)) text = '"' + text.replace(/"/g, '""') + '"';
  return text;
}

// columns: [{ label, value: (row) => any }]
export function toCsv(columns, rows) {
  const lines = [columns.map(c => cell(c.label)).join(",")];
  rows.forEach(row => lines.push(columns.map(c => cell(c.value(row))).join(",")));
  return lines.join("\r\n") + "\r\n";
}

// Starts a download in the browser.
export function downloadText(filename, text) {
  const blob = new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" });   // BOM so Excel reads UTF-8 names
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
