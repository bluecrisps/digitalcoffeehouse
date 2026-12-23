const markers = [
  ["agenda-categories container", '<div class="agenda-categories" id="agenda-categories">'],
  ["daily tab", 'data-category="daily"'],
  ["economy tab", 'data-category="economy"'],
  ["agenda-list ol", '<ol class="agenda-list" id="agenda-list">'],
  ["JS placeholder comment", "JavaScript로 렌더링"],
];
const res = await fetch("http://127.0.0.1:3000/");
const html = await res.text();
console.log("status", res.status, "bytes", html.length);
for (const [name, m] of markers) console.log(name, html.includes(m));
const count = (html.match(/data-category=/g) || []).length;
console.log("data-category attrs:", count);
await fetch("http://127.0.0.1:3000/api/agendas", { method: "GET" }).then(async r => {
  const j = await r.json();
  console.log("agendas", j.agendas.length, j.agendas.map((a) => a.key + ":" + a.category).join(", "));
});
