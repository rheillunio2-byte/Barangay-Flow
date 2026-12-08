// Fills a document template and prints it.
// A printed certificate is only a draft of the barangay's decision: staff may print
// only requests that were approved or released, and the sheet says it needs the
// official seal and signature.

const PLACEHOLDERS = ["full_name", "address", "purpose", "date_issued", "reference_no", "barangay_name"];

// Replaces {{full_name}} etc. Unknown placeholders are left visible so staff can spot typos.
export function fillTemplate(template, values) {
  return String(template || "").replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key) =>
    PLACEHOLDERS.includes(key) ? String(values[key] ?? "") : match);
}

export function canPrint(status) {
  return status === "approved" || status === "released";
}

// Returns the sheet as page elements (text only, never HTML).
export function buildSheet({ title, body, barangayName, signatoryNote, footer }) {
  const sheet = document.createElement("article");
  sheet.className = "print-sheet";
  const add = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = text;
    sheet.append(node);
    return node;
  };
  add("p", "ps-head", "Republic of the Philippines");
  add("p", "ps-head strong", barangayName);
  add("h2", "ps-title", String(title).toUpperCase());
  add("div", "ps-body", body);
  const sign = document.createElement("div");
  sign.className = "ps-sign";
  const line = document.createElement("span");
  line.className = "ps-line";
  sign.append(line);
  const label = document.createElement("span");
  label.textContent = signatoryNote || "Authorized Barangay Official";
  sign.append(label);
  sheet.append(sign);
  add("p", "ps-foot", footer || "Not valid without the barangay's official seal and the signature of an authorized official.");
  return sheet;
}

// Prints a sheet using the browser's print dialog. Only the sheet is printed
// (see the @media print rules in styles.css).
export function printSheet(sheet) {
  const area = document.createElement("div");
  area.id = "printArea";
  area.append(sheet.cloneNode(true));
  document.body.append(area);
  const cleanup = () => { area.remove(); window.removeEventListener("afterprint", cleanup); };
  window.addEventListener("afterprint", cleanup);
  window.print();
  if (!window.matchMedia("print").matches) setTimeout(cleanup, 500);   // in case afterprint never fires
}
