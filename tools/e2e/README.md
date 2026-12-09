# Pruebas en el navegador (Playwright)

Scripts que recorren DeepLog en un Chromium real: flujos completos, capturas
para comparar antes y después, desbordamiento horizontal y avisos de la CSP.
Son los que se usaron para verificar las PR #10 a #13 y la rama del mapa.

> **Solo contra una instancia DE PRUEBAS.** Entran con la cuenta demo y varios
> crean y borran inmersiones y cuentas. Todos exigen la variable `BASE` y no
> tienen valor por defecto, para que nunca apunten por error a la app con tu
> bitácora real (en Docker, `http://localhost:8080`).

## Preparar una instancia de pruebas

Usa una base de datos aparte, `deeplog_pruebas`, dentro del mismo PostgreSQL
de Docker, y levanta la API y la web de pruebas con Node en otros puertos
(3100 y 8180). Así tus datos reales no se tocan.

```bash
# 1. Base de datos de pruebas (el contenedor deeplog-db de docker compose)
docker exec deeplog-db createdb -U deeplog_user deeplog_pruebas

# 2. Dependencias (una vez)
cd backend && npm ci && cd ..
cd tools/e2e && npm ci && npx playwright install chromium && cd ../..

# 3. API de pruebas (aplica las migraciones al arrancar). Usa el usuario y
#    la contraseña de tu .env si los cambiaste.
cd backend && NODE_ENV=development PORT=3100 DB_HOST=127.0.0.1 \
  DB_NAME=deeplog_pruebas UPLOADS_DIR=/tmp/deeplog-pruebas-uploads \
  TRUST_PROXY_HOPS=1 node src/server.js

# 4. Web de pruebas, en otra terminal, con la misma CSP que nginx
WITH_CSP=1 API_PORT=3100 node tools/e2e/web.js frontend 8180

# 5. Cuenta demo con 20 inmersiones (una vez)
curl -s -X POST localhost:8180/api/v1/auth/register -H 'content-type: application/json' \
  -d '{"firstName":"Carlos","lastName":"Prueba","email":"carlos.prueba@example.com","password":"DeepLog2026!"}'
cd backend && DB_HOST=127.0.0.1 DB_NAME=deeplog_pruebas node scripts/seed-demo-dives.js carlos.prueba@example.com
```

Varios scripts cuentan con exactamente esas **20 inmersiones** (por ejemplo,
«8 de 20»). Si añades inmersiones a la cuenta demo, recrea la base de pruebas.

## Scripts

Todos se lanzan desde `tools/e2e` con `BASE=http://localhost:8180 node <script>`.
Imprimen líneas `PASS` / `FAIL`; las capturas van a `tools/e2e/salida/` (ignorada por git).

| Script | Qué comprueba |
| --- | --- |
| `sweep.js` | Sin desbordamiento horizontal de 320 a 1440 px en las seis pestañas, y sin errores de consola ni de la CSP |
| `consola.js` | Errores de consola y de página al cargar (útil cuando la app no arranca) |
| `baseline.js <carpeta>` | 36 capturas deterministas (dos temas, escritorio y móvil) |
| `compare.py <a> <b>` | Diferencia de píxeles entre dos carpetas de `baseline.js`: «noise?» o «REAL CHANGE» |
| `e2e-arreglos.js [light\|dark] [escritorio\|movil]` | Coma decimal, aviso global, foco al paginar, nombres accesibles y botón cargando (PR #12) |
| `busqueda-flujo.js` | Buscador, filtros, chips, orden, URL, historial y foco (PR #13). Cuenta con 20 inmersiones |
| `aprendizaje.js` | Pestaña Aprendizaje: navegación, enlace directo, teclado, móvil y estado vacío (PR #11) |
| `mapa-flujo.js` | Mapa privado: carga diferida, teselas, ficha, enlace `near`, teclado, filtros, selector del formulario y 0 peticiones externas (rama `mejora/mapa-privado`). `THEME=dark\|light` |
| `condiciones-flujo.js [light\|dark] [escritorio\|movil]` | Condiciones y gas: validaciones, ficha, consumo, PDF, compartir, editar y rellenar desde las notas (TD-046) |
| `registro-rapido.js [light\|dark] [escritorio\|movil]` | Registro rápido en dos niveles, «Empezar desde la última», barra de la ficha, borrado desde la ficha, inmersiones previas y entrada directa tras crear cuenta (TD-049) |
| `sesion-flujo.js` | La sesión sobrevive a recargas, dos pestañas, cortes de red, 429 y 5xx (E1, E19, TD-048) |
| `coma-check.js` | Reproduce en Chromium que `type="number"` perdía la coma decimal (motivo de U1) |

Para comparar dos versiones: genera `baseline.js` con cada una sobre la
**misma** base de datos y pasa `compare.py`.
