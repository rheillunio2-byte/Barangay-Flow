// Small charts drawn with plain page elements. No chart library is used.
// Every chart also shows its numbers as text, so nothing depends on seeing colours or shapes.

const SVG = "http://www.w3.org/2000/svg";

// Bar lengths as whole percentages of the largest value (the largest is always 100).
export function barPercents(values) {
  const max = Math.max(0, ...values);
  return values.map(v => (max > 0 ? Math.round((v / max) * 100) : 0));
}

// Horizontal bars: items = [{ label, value }]. format turns a value into text.
export function barList(items, { format = String, emptyText = "Nothing to show for these dates." } = {}) {
  if (!items || items.length === 0) {
    const p = document.createElement("p");
    p.className = "empty-state"; p.textContent = emptyText;
    return p;
  }
  const widths = barPercents(items.map(i => i.value));
  const list = document.createElement("ul");
  list.className = "bar-list";
  items.forEach((item, i) => {
    const li = document.createElement("li");
    const label = document.createElement("span"); label.className = "bar-label"; label.textContent = item.label;
    const track = document.createElement("span"); track.className = "bar-track"; track.setAttribute("aria-hidden", "true");
    const fill = document.createElement("span"); fill.className = "bar-fill"; fill.style.width = widths[i] + "%";
    track.append(fill);
    const value = document.createElement("b"); value.className = "bar-value"; value.textContent = format(item.value);
    li.append(label, track, value);
    list.append(li);
  });
  return list;
}

// Column heights in pixels for a given chart height (the tallest column fills it).
export function columnHeights(values, chartHeight) {
  const max = Math.max(0, ...values);
  return values.map(v => (max > 0 ? Math.round((v / max) * chartHeight) : 0));
}

// Vertical columns for a time series: points = [{ label, value }].
export function columnChart(points, { title, format = String } = {}) {
  const width = Math.max(320, points.length * 56), height = 170, chartH = 110, top = 28;
  const heights = columnHeights(points.map(p => p.value), chartH);
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", width);           // natural size; the CSS only shrinks it on small screens
  svg.setAttribute("height", height);
  svg.setAttribute("class", "column-chart");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `${title || "Chart"}: ` + points.map(p => `${p.label} ${format(p.value)}`).join(", "));
  const step = width / points.length;
  points.forEach((p, i) => {
    const barW = Math.min(30, step * 0.6), x = i * step + (step - barW) / 2, y = top + chartH - heights[i];
    const rect = document.createElementNS(SVG, "rect");
    rect.setAttribute("class", "col-bar"); rect.setAttribute("x", x); rect.setAttribute("y", y);
    rect.setAttribute("width", barW); rect.setAttribute("height", Math.max(heights[i], p.value > 0 ? 2 : 0)); rect.setAttribute("rx", 3);
    const value = document.createElementNS(SVG, "text");
    value.setAttribute("class", "col-value"); value.setAttribute("x", x + barW / 2); value.setAttribute("y", y - 6); value.setAttribute("text-anchor", "middle");
    value.textContent = format(p.value);
    const label = document.createElementNS(SVG, "text");
    label.setAttribute("class", "col-label"); label.setAttribute("x", x + barW / 2); label.setAttribute("y", top + chartH + 18); label.setAttribute("text-anchor", "middle");
    label.textContent = p.label;
    svg.append(rect, value, label);
  });
  const wrap = document.createElement("div");
  wrap.className = "chart-scroll";
  wrap.append(svg);
  return wrap;
}
