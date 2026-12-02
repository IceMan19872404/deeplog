# DeepLog: instrucciones para Claude

Bitácora de buceo personal: backend Node/Express + PostgreSQL 16 y frontend
PWA en JavaScript sin compilación, servido por nginx con una CSP estricta.
**Al empezar una sesión, lee `docs/TRASPASO.md`**: dice en qué punto está cada
rama y PR, qué falta y qué decidió el propietario.

## Idioma
- **Toda la comunicación con el usuario es en español, SIEMPRE**: mensajes,
  resúmenes, informes de agentes que se le reenvíen, preguntas, descripciones de
  PR y mensajes de commit.
- Si un agente o una herramienta devuelve texto en inglés, tradúcelo antes de
  enseñárselo al usuario.
- Los textos de la interfaz de la app también son en español. Los nombres en el
  código pueden seguir en inglés.

## Flujo de trabajo
- Las fusiones a `main` solo se hacen con la aprobación explícita del usuario.
- Las ramas fusionadas las borra el usuario.
- Nunca pidas ni aceptes que el usuario pegue un token o una contraseña en el chat.
- Nada que cueste dinero ni que envíe los datos del usuario a terceros (por
  ejemplo, el mapa es 100 % privado).
- Antes de aplicar un cambio visual, enseña capturas o una propuesta y espera
  su elección.

## Reglas técnicas
- **Versiones:** todo archivo del frontend que cambie (y los que lo importen)
  lleva un `?v=` nuevo y se sube la `CACHE` de `frontend/service-worker.js`.
  Los archivos versionados se sirven cache-first. Todo archivo nuevo va al
  precache.
- **Migraciones:** nunca edites una migración existente; usa el siguiente
  número libre. Si cambia el contrato, regenera `backend/openapi.json` con
  `node scripts/build-openapi.js`.
- **Decisiones:** documenta cada cambio de criterio como una TD nueva en
  `docs/TECHNICAL_DECISIONS.md`, y los errores o mejoras pendientes en
  `docs/PENDIENTES.md`.
- **Estilos:** van en `frontend/styles/NN-*.css`, en orden; los colores
  literales solo en bloques `:root` (lo comprueba un test). Las reglas
  `:hover` van dentro de `@media (hover: hover)`.
- **Patrones web:** antes de tocar diálogos, formularios, pestañas, consultas
  de contenedor, etc., consulta la skill `modern-web-guidance`.
- **Antes de dar algo por terminado:**
  - `npm run check && npm test` en `frontend/`;
  - `DB_HOST=127.0.0.1 npm test` en `backend/`, con PostgreSQL;
  - los scripts de `tools/e2e` que toquen lo cambiado, **siempre contra una
    instancia de pruebas, nunca contra la bitácora real** (ver su README).
- **Commits:** pequeños, en español, y terminados con las líneas de
  atribución que indique el entorno.
