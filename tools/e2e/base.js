// The DeepLog these scripts drive. They log in with the demo account and
// several of them CREATE AND DELETE dives and accounts, so BASE must point
// to a test instance with its own database, never to the app with your
// real logbook. There is deliberately no default.
const base = process.env.BASE;
if (!base) {
  console.error("Falta BASE: indica la URL de una instancia DE PRUEBAS (p. ej. BASE=http://localhost:8180). Nunca la de tus datos reales.");
  process.exit(2);
}
module.exports = base.replace(/\/$/, "");
