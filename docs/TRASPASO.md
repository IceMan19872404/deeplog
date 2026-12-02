# Traspaso del proyecto a Claude Code

Estado a 2 de diciembre de 2026. Este documento resume en qué punto está cada
línea de trabajo, qué decidió el propietario y cómo se ha trabajado, para que
cualquier sesión nueva (Claude Code en el Mac del propietario) siga sin
reconstruir nada. Las reglas permanentes están en `CLAUDE.md`.

## 1. Ramas y PR en curso

Las PR están **apiladas**: cada una parte de la anterior porque tocan los
mismos archivos. Se fusionan en este orden, y solo con la aprobación explícita
del propietario.

| Orden | Rama | Base | Estado |
| --- | --- | --- | --- |
| 1 | `mejora/centrado-aprendizaje-variante-a` | `main` | **PR #11** abierta, CI en verde. Pestaña Aprendizaje y centrado completo (TD-043) |
| 2 | `arreglo/usabilidad-rapida` | la de #11 | **PR #12** abierta. Coma decimal, contraste, avisos y accesibilidad (TD-044) |
| 3 | `mejora/busqueda-filtros` | la de #12 | **PR #13** abierta. Búsqueda y filtros (TD-045, migración 012) |
| 4 | `mejora/mapa-privado` | la de #13 | Terminada y verificada, **sin PR todavía**. Mapa por sitios (TD-047) |
| 5 | `mejora/condiciones-gas` | la de #12 | **A medias**, último commit «WIP». Ver sección 2 |

- Al fusionar #11, comprueba que la base de #12 pasa a `main`. GitHub solo lo
  hace solo si se borra la rama ya fusionada; si no, cámbiala a mano
  (`gh api -X PATCH repos/IceMan19872404/deeplog/pulls/12 -f base=main`) y
  haz lo mismo con cada PR siguiente.
- La CI (`.github/workflows/ci.yml`) solo corre en PR contra `main`. Para una
  rama apilada, lánzala a mano:
  `gh api -X POST repos/IceMan19872404/deeplog/actions/workflows/ci.yml/dispatches -f ref=<rama>`.
- Antes de abrir la PR del mapa, comprueba en la CI que la imagen
  `postgres:16-alpine` crea la extensión `unaccent` de la migración 012. Si no
  la crea, la migración usa un respaldo con `translate()` que solo se ha
  probado a mano.
- Las ramas `revision/*`, `refactor/*` y `feature/*` ya fusionadas las puede
  borrar el propietario. `feature/consumo-aire` ya está absorbida por
  `mejora/condiciones-gas`.

### Verificación de la rama del mapa (incluye #11, #12 y #13)
- Frontend: 174 pruebas. Backend: 101 pruebas.
- `tools/e2e`:
  - `sweep.js` (seis pestañas sin desbordamiento ni errores de la CSP);
  - `busqueda-flujo.js` 51/51;
  - `mapa-flujo.js` 21/21 por tema;
  - `e2e-arreglos.js` 26/26;
  - `aprendizaje.js` 46/46.
- Las capturas frente a `main` solo cambian en lo previsto.

## 2. Condiciones, gas y consumo de aire (`mejora/condiciones-gas`)

Aprobado por el propietario. El agente se paró por el límite de uso.

**Hecho:**
- Migración **013**: hora de entrada, temperaturas del agua y del aire,
  visibilidad, corriente, tipo de entrada, presiones inicial y final, gas
  (aire o nitrox con % O₂) y profundidad media. Todos opcionales y con
  restricciones coherentes.
- `backend/src/utils/air-consumption.js`, que retoma `feature/consumo-aire`.
  Calcula el consumo en superficie en L/min = (P_ini − P_fin) × litros ÷
  (minutos × presión media). Usa la profundidad media registrada o, si no
  hay, la estima con el perfil esquemático.
- API, compartir (`includeConditions`, desactivado por defecto), exportación
  JSON y CSV, e `/insights`. `openapi.json` regenerado (corrige también E8).
- Frontend:
  - sección plegable «Condiciones y gas» en el formulario;
  - datos en la ficha y en el PDF;
  - gráfica de consumo en Estadísticas (`air-consumption-chart.js`);
  - `conditions.js`;
  - `notes-parser.js`: propone rellenar los campos a partir de las notas, por
    ejemplo «200 bar… 65 bar», siempre con confirmación.
- Pruebas: backend 98/98 y frontend 163/163.

**Falta:**
1. Revisar el commit «WIP», que no está verificado.
2. Recorrido en el navegador:
   - crear una inmersión con condiciones (decimales con coma);
   - ver el consumo en la ficha y en Estadísticas;
   - editar;
   - rellenar desde las notas;
   - PDF y compartir.
3. Capturas en escritorio y móvil, en los dos temas.
4. README, TD-046 y `docs/PENDIENTES.md` (M1 y U8 resueltos).
5. Apilar la rama sobre `mejora/mapa-privado`, la última de la pila, y
   renumerar versiones y caché (ver sección 4).

## 3. Lo siguiente, en orden

1. **Importar el historial** (aprobado):
   - UDDF, CSV de Subsurface, cualquier CSV emparejando columnas y la propia
     exportación de DeepLog;
   - vista previa, aviso de duplicados (misma fecha y nombre o centro) y todo
     o nada en una transacción;
   - el archivo se lee en el navegador y solo se envía lo elegido;
   - si UDDF trae el perfil real, usar la profundidad media verdadera para el
     consumo.

   Pendiente de respuesta: el propietario mirará si la app MySSI permite
   exportar. No se ha encontrado ninguna prueba de que lo permita; si no,
   bastará con una plantilla CSV.
2. **Diseño para móvil**: el propietario quiere centrarse en él cuando la web
   esté completa. Es la misma web responsive, instalable como PWA, no una
   app aparte. Punto de partida: la barra inferior con seis pestañas (TD-043).
3. **Resto del análisis de usabilidad y producto**, en el documento «DeepLog:
   análisis de usabilidad y producto» de la cuenta del propietario:
   - U4 y el registro rápido: formulario en dos niveles y «Empezar desde la
     última inmersión»;
   - U6 «Editar» y «Eliminar» dentro de la ficha, y quitar «Eliminar» de las
     tarjetas;
   - U7 número de inmersiones previas a DeepLog;
   - U9 «Compartir» y «PDF» más arriba en la ficha;
   - U11 entrar directamente tras registrarse;
   - E1 sesión que se pierde al recuperar la conexión;
   - perfil dibujado por el usuario.
4. `docs/PENDIENTES.md` tiene el resto: errores conocidos E2 a E18 y mejoras
   M2 en adelante.

## 4. Cómo se ha trabajado (convenciones)

- **Versiones y caché:** los archivos con `?v=` se sirven cache-first (nginx
  inmutable y service worker). Cada archivo del frontend que cambia, y los
  que lo importan en cadena, lleva una versión nueva. La `CACHE` del service
  worker también sube.
  - Usadas hasta ahora: `20261129-1`/`-2`/`-3`/`-4` y `20261130-1` a `-4`;
    caché `deeplog-shell-v22` en la rama del mapa (v21 en condiciones, que
    habrá que subir).
  - Todo archivo nuevo va al precache (`tests/pwa-shell.test.js` lo exige).
- **Migraciones:** nunca se edita una existente. 012 es la búsqueda y 013 las
  condiciones. **TD:** la siguiente libre es TD-048 (TD-046 está reservada
  para condiciones).
- **Comprobaciones:**
  - `npm run check && npm test` en el frontend; `npm run check` revisa ya
    todos los módulos (antes solo el primero; arreglado en #13);
  - `DB_HOST=127.0.0.1 npm test` en el backend, con PostgreSQL;
  - `node scripts/build-openapi.js` si cambia el contrato;
  - y `tools/e2e` (ver su README; **solo contra una instancia de pruebas**).
- **Commits** en español, pequeños y verificados. **PR** en español con
  resumen y verificación.
- **Modern Web Guidance:** antes de tocar patrones web (diálogos,
  formularios, pestañas, consultas de contenedor…), consultar la skill
  `modern-web-guidance` y citar las guías usadas. Están documentadas en
  TD-040.
- Al apilar ramas, comprobar que los cambios de cada agente siguen intactos.
  Comparar los diffs normalizando las versiones detectó dos errores de
  integración en #13.

## 5. Decisiones del propietario

- Toda la comunicación, en español.
- Las fusiones a `main`, solo con su aprobación. Las ramas las borra él.
- Nada que cueste dinero.
- El mapa, 100 % privado: sin proveedores de teselas ni geocodificación.
- Centrado de los recuadros: **variante A** (completo).
- Barra inferior móvil con seis pestañas: se revisará en la fase de móvil.
- Su ordenador de buceo es un Cressi Leonardo: no exporta ni registra la
  profundidad media. Usa la app de SSI para certificaciones y validaciones;
  DeepLog no valida ni firma inmersiones.

## 6. Documentos de referencia

- `README.md`, `docs/TECHNICAL_DECISIONS.md` (TD-001 a TD-047) y
  `docs/PENDIENTES.md`.
- `tools/e2e/README.md`: pruebas en el navegador.
- «DeepLog: análisis de usabilidad y producto», en la cuenta del propietario:
  10 problemas principales de usabilidad, recomendaciones con evidencias,
  comparativa con 13 apps y el plan de prueba con 5 buceadores.
