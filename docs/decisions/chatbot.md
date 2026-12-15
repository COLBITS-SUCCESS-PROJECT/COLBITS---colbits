# SPEC-CHAT · Asistente conversacional por reglas (consultas predefinidas)

| Campo | Valor |
| --- | --- |
| ID | SPEC-CHAT |
| Historia | As a consultation user, I want a chat that answers in Spanish from a fixed set of questions about my part of the network, so that I get answers without going through every view. |
| Versión | 1.4 · 14 dic 2026 |
| Estado | Implementado (v1.3: SMAC y alarmas de transformador, sección 13, verificado contra la base de datos el 14 dic 2026). Revisión de viabilidad en 11.1.1; ajustes de la prueba manual (B7) en la tabla 4.2 y el historial |
| Alcance | Backend (`ChatModule`: interpretación de la pregunta, consultas, exportación XLSX) y frontend (`features/chatbot`: conversación real en lugar de la vista previa) |
| Presupuesto | **6 horas** de vibe coding supervisado con Claude Code. Hay una revisión de viabilidad a los 30 min (sección 11): si no se pasa, la historia no se hace |
| Requisitos cubiertos | F-81, F-84, F-86, F-87, F-88 · parcial: F-82, F-89 · RF-IA-01, RF-IA-04, RF-IA-06, RF-IA-07, RF-IA-08 (sin botón al mapa) · parcial: RF-IA-02 |
| Depende de | **SPEC-INACT v1.0** (inactivos: `InactiveDevicesService`) · agrupación y clasificación de fallas ya implementadas (`FaultsService`, `FaultIndicatorsService`, F-48 a F-50) · `ScopeService` y `applyNodeScope` (F-10) · exportación XLSX de `faults/report/report-xlsx.ts` |
| Fuentes | Scope v6.0 §4.8 (RF-IA) · Requirements Specification v2.0 (F-81 a F-89) · Technical Annex v1.1 §5.3 (Figura 8) |

---

## 0. Cómo se usa este spec (SDD)

1. **Fuente de verdad.** Si el código o un test contradicen este spec, se corrige el código. Si la regla está mal, primero se cambia el spec y después el código.
2. **Sin IA.** El asistente **no** usa modelos de lenguaje, embeddings, RAG ni servicios externos. Interpreta con reglas fijas (palabras clave y un catálogo de lugares) y responde con plantillas de texto. Esto es lo que pide RF-IA: "un conjunto acotado de consultas predefinidas; no genera consultas libres contra la base de datos".
3. **No se duplica lógica.** Cada respuesta sale de un servicio que ya existe (mismas cifras que las vistas, F-85). El chat solo decide **qué** servicio llamar, **con qué filtro**, y redacta el resultado.
4. **Trazabilidad.** Cada CA de la sección 9 tiene al menos un test que lo cita (`[CA-CHAT-xx]`).
5. **Etiquetas de origen:** **[REQ]** requisito de Colbits · **[INACT]** regla heredada de SPEC-INACT · **[DC]** decisión de este spec (sección 12).

---

## 1. Alcance

**Incluye (versión 1.0, las 8 preguntas del equipo)**

| # | Pregunta de ejemplo | Intención |
| --- | --- | --- |
| 1 | ¿Cuántos Falcons hay en X subestación? | `CONTAR_DISPOSITIVOS` |
| 2 | ¿cuántos falcons hay en X circuito? | `CONTAR_DISPOSITIVOS` |
| 3 | ¿Cuántos nodos con Falcon hay en X zona? | `CONTAR_NODOS_CON_DISPOSITIVO` |
| 4 | Me puedes compartir un listado de los Falcon instalados en X | `LISTAR_DISPOSITIVOS` |
| 5 | Dame el Excel con la cantidad de Falcons por nodo. | `EXCEL_DISPOSITIVOS_POR_NODO` |
| 6 | ¿Qué fallas hubo hoy? | `FALLAS_PERIODO` |
| 7 | ¿Qué Falcons están inactivos? | `DISPOSITIVOS_INACTIVOS` |
| 8 | ¿Cuántas aperturas hubo hoy? | `APERTURAS_PERIODO` |

Además hay tres intenciones de control: `SOLICITUD_ESCRITURA` (F-87), `AYUDA` y `NO_ENTENDIDO`.

- El usuario puede escribir con mayúsculas o minúsculas, con o sin tildes y con o sin signos ¿?.
- Cualquier pregunta puede llevar un lugar (zona, subestación, circuito o nodo) y, en fallas y aperturas, un periodo.
- La ventana del chat muestra chips con preguntas sugeridas, como en la Figura 8 del Anexo.

**No incluye (queda para otra versión)**
- Modelos de IA de cualquier tipo, incluido RAG.
- Las consultas de RF-IA-03 (sobrecarga, desbalance, ranking de nodos, fallas más largas, distribución por clasificación, batería o panel degradado, caída libre, comparación de periodos). Con este diseño cada una es **una fila más** en la tabla de reglas (sección 4.2) y un manejador.
- "Estado de una zona, subestación, circuito o nodo" y "nodos con fusible abierto" de RF-IA-02. Se pueden agregar igual que las anteriores.
- El botón que centra el nodo en el mapa (F-89, RF-IA-08). La respuesta ya incluye los nodos (`node_names`) para que se pueda agregar después (P2).
- Memoria de conversación: cada mensaje se interpreta solo, sin mirar los anteriores [DC-04].
- Tolerancia a errores de escritura en nombres ("subestacion nortte"). P2, opcional en la sección 11.
- Generación de PDF desde el chat.

---

## 2. Arquitectura

```text
Frontend (features/chatbot)                 Backend (src/chat)
───────────────────────────                 ───────────────────────────────────────────────
ChatbotWindow ── POST /chat {message} ──►   ChatController (AuthGuard)
  burbujas, tabla, chips,                     │ scope = ScopeService.resolve(userId)
  nota de alcance y rango,                    ▼
  botón "Descargar Excel"                    ChatService.answer(message, scope, now)
        ▲                                     1. normalize(message)              (chat-text.ts)
        │                                     2. detectIntent(text)              (chat-intents.ts)
        │                                     3. resolveArea(text, scope)        (chat-area.ts)
        │                                     4. resolvePeriod(text, now)        (chat-period.ts)
        │                                     5. handler[intent](area, period)   (chat-handlers.ts)
        └──────────── ChatAnswerDto ◄──────── 6. plantilla de texto en español   (chat-messages.ts)

GET /chat/export/devices-by-node?... ──►     XLSX con la misma área (reusa el escritor de report-xlsx)
```

Archivos nuevos del backend (todos en `backend/src/chat/`):

| Archivo | Qué hace | Lógica pura (test sin BD) |
| --- | --- | --- |
| `chat.module.ts` | Importa `ScopeModule`, `DeviceModule`, `HistoryModule`, `AuthModule`, `TypeOrmModule.forFeature([Node, User, TokenBlacklist])` | — |
| `chat.controller.ts` | `POST /chat` y `GET /chat/export/devices-by-node` (§13.1; antes `falcons-by-node`) | — |
| `chat.service.ts` | Orquesta los pasos 1 a 6 | — |
| `chat-text.ts` | `normalize()` | ✔ |
| `chat-intents.ts` | Tabla de reglas y `detectIntent()` | ✔ |
| `chat-period.ts` | `resolvePeriod()` | ✔ |
| `chat-area.ts` | Catálogo de lugares en alcance y `resolveArea()` (la coincidencia es pura; la carga del catálogo usa BD) | ✔ (coincidencia) |
| `chat-handlers.ts` | Un manejador por intención; llama a los servicios existentes | — |
| `chat-messages.ts` | Plantillas de texto en español | ✔ |
| `chat-devices.sql.ts` | La única consulta nueva: Falcons y SMAC asignados por nodo (secciones 6.3 y 13.1; antes `chat-falcons.sql.ts`) | — |
| `dto/chat-answer.dto.ts` | Contrato de la sección 7 | — |

---

## 3. Paso 1 · Normalización del texto

`normalize(s)`:
1. `toLowerCase()`.
2. Quitar tildes y diéresis: `normalize('NFD').replace(/[̀-ͯ]/g, '')` (la ñ pasa a n; no afecta ninguna palabra clave).
3. Quitar `/` sin dejar espacio (`S/E` → `se`) y cambiar `¿ ? ¡ ! . , ; : " ' ( )` por espacio.
4. **Unir letras y número de un código:** el guion entre letras o números desaparece (`cir-07` → `cir07`, `SUB-N-001` → `subn001`), y los prefijos de código `cir`, `cto` y `sub` se unen al número que les sigue tras un espacio (`cir 07` → `cir07`, `CTO 1` → `cto1`).
5. Quitar los ceros a la izquierda de los números de **código**: un número pegado a letras (`cir07` → `cir7`, `subn001` → `subn1`) o un número suelto de 1 a 4 cifras (`04` → `4`). Los nombres de nodo (10 cifras, por ejemplo `0000226153`) **no** se tocan: se comparan completos [DC-06].
6. Unificar espacios.

Ejemplo: `"¿Cuántos FALCONS hay en el Circuito CIR-07?"` → `"cuantos falcons hay en el circuito cir7"`.

La misma función se aplica a los nombres del catálogo (sección 5), así ambos lados se comparan normalizados.

---

## 4. Paso 2 · Detección de la intención

### 4.1 Cómo se decide

- Las reglas se evalúan **en orden** y gana **la primera** que cumple. No hay puntajes. Así el resultado es predecible y fácil de probar [DC-01].
- Una regla se cumple si el texto contiene **al menos una palabra de cada grupo `requiere`** y **ninguna** de `excluye`.
- Las palabras clave son **raíces** que deben aparecer al **inicio de una palabra** del texto: la raíz `falcon` coincide con `falcon`, `falcons` y `falcones`, pero no con `xfalcon`. Se implementa con `\b` + raíz.
- Las raíces de varias palabras (`sin report`) se comparan con la frase completa.

### 4.2 Tabla de reglas (en este orden)

| Orden | Intención | requiere (un elemento de cada grupo) | excluye |
| --- | --- | --- | --- |
| 1 | `SOLICITUD_ESCRITURA` | [`borr`, `elimin`, `modific`, `cambi`, `actualiz`, `agreg`, `crea`, `insert`, `reinici`, `apag`, `cierr`, `cerr`] | — |
| 2 | `AYUDA` | [`ayuda`, `que puedes`, `que sabes`, `opciones`, `que preguntas`, `como funciona`] | — |
| 2b | `NO_ENTENDIDO` (rankings de RF-IA-03, aún no soportados) | [`ranking`, `con mas`, `con menos`, `mas fallas`, `menos fallas`, `peor`, `mayor`, `menor`] | — |
| 3 | `SOBRECARGA_PERIODO` | [`sobrecarg`, `sobre carga`, `carga alta`, `exceso de carga`] | — |
| 4 | `DESBALANCE_PERIODO` | [`desbalanc`, `desequilibr`, `vuf`, `cuf`] | — |
| 5 | `ALARMAS_FASE_PERIODO` | [`fase`] | [`falla`, `fallo`, `apertur`, `fusible`] |
| 6 | `EXCEL_DISPOSITIVOS_POR_NODO` | [`excel`, `xlsx`, `hoja de calculo`, `descarg`, `export`] · DISPOSITIVO | — |
| 7 | `DISPOSITIVOS_INACTIVOS` | [`inactiv`, `sin report`, `no report`, `sin dato`, `desconect`, `caid`, `sin comunic`] | — |
| 8 | `CONTAR_NODOS_CON_DISPOSITIVO` | [`nodos`] · DISPOSITIVO · [`cuant`, `cantidad`, `numero`, `total`] | — |
| 9 | `LISTAR_DISPOSITIVOS` | DISPOSITIVO · [`list`, `cuales`, `compart`, `muestr`, `mostr`, `dame`, `ver`, `instalad`, `detalle`] | [`cuant`, `cantidad`, `numero`, `total`] |
| 10 | `CONTAR_DISPOSITIVOS` | DISPOSITIVO | — |
| 11 | `APERTURAS_PERIODO` | [`apertur`, `abri`, `abiert`, `fusible`] | — |
| 12 | `FALLAS_PERIODO` | [`falla`, `fallo`, `evento`, `incidente`, `averia`] | — |
| 13 | `NO_ENTENDIDO` | (siempre) | — |

DISPOSITIVO = [`falcon`, `smac`, `transformador`, `trafo`, `dispositiv`, `equipo`].

Notas:
- `SOLICITUD_ESCRITURA` va primero para que "borra los falcons del circuito 7" nunca llegue a una consulta (F-87).
- Las tres reglas de transformador (3 a 5) van antes de las de dispositivo, porque sus preguntas suelen nombrar "transformadores" ("¿qué transformadores tuvieron sobrecarga?"), y antes de inactivos, para que "caída de fase" no sea un inactivo.
- `DISPOSITIVOS_INACTIVOS` va antes de contar y listar para que "¿cuántos falcons están inactivos?" responda con inactivos. En v1.0 el asistente siempre lista los inactivos con su total (sección 6.6).
- `CONTAR_DISPOSITIVOS` es la regla por defecto cuando aparece una palabra de dispositivo y no se cumple otra (por ejemplo "falcons en el circuito 7").
- La regla 5 pide el plural `nodos`: el singular `nodo` casi siempre anuncia un lugar ("falcons del nodo 0000100001") y no la pregunta por nodos con Falcon (B7).
- La regla 2b evita responder una cifra equivocada a un ranking ("¿cuál es el falcon con más fallas?"): mejor "no entendí" con sugerencias que contar Falcons (B7).
- Si se agregan intenciones de RF-IA-03, se insertan en esta tabla en la posición adecuada y con su CA de enrutamiento.

---

## 5. Paso 3 · El lugar (zona, subestación, circuito o nodo)

### 5.1 Catálogo

En cada pregunta (o con un caché de 60 s por usuario [DC-05]) se carga el catálogo de lugares **dentro del alcance del usuario**:

| Tipo | Origen | Palabras que lo anuncian |
| --- | --- | --- |
| `ZONE` | `public.zones` | `zona`, `anillo`, `ring` |
| `SUBSTATION` | `public.substations` (nombre y `code`) | `subestacion`, `sub` (pegado a un número: `sub1`) |
| `CIRCUIT` | `public.circuits` | `circuito`, `alimentador`, `cir` y `cto` (pegados a un número: `cir7`, `cto1`) |
| `NODE` | `public.nodes` | `nodo` (solo si le sigue un número) |

- Una subestación se encuentra también por su nombre sin el prefijo `S/E` (`sur 3`, `norte 1`), como suelen escribirlo los usuarios (B7).
- `se` **no** anuncia subestación: es una palabra común ("se abrieron"). Un nombre como `S/E NORTE 1` (normalizado `se norte 1`) se encuentra igual por el paso 2 de 5.2 [DC-10].
- Una zona, subestación o circuito está en el catálogo si al menos un nodo del alcance le pertenece (`applyNodeScope` sobre `nodes`, como en `InactiveDevicesService`). Un administrador ve todo.
- Por cada lugar se guardan su `id`, su nombre original (para mostrarlo), su nombre normalizado (y su código normalizado, en subestaciones) y su padre (subestación de un circuito, circuito de un nodo, zona de una subestación). Si el nombre tiene un número (`CTO 1`, `North Ring 01`), se guarda también el número solo (`1`), que se usa en 5.2 paso 1.
- **Los nombres de circuito se repiten** entre subestaciones (en los datos del generador, `CTO 1` existe en las tres). Por eso un circuito se muestra siempre con su subestación: "Circuito CTO 1 (S/E NORTE 1)" [DC-11].

### 5.2 Algoritmo de coincidencia

1. **Con palabra de tipo.** Si el texto contiene una palabra que anuncia un tipo (por ejemplo `circuito`), se toma lo que sigue a esa palabra (hasta 4 palabras) y se compara solo con los lugares de ese tipo:
   - nombre normalizado completo, o
   - el número solo (`circuito 7` coincide con `CIR-07`).
   - Se saltan antes los artículos (`el`, `la`, `los`, `las`, `de`, `del`, `en`). Si lo que sigue está vacío, es otra palabra de tipo o una palabra de relleno (`con`, `por`, `y`, `hay`, `que`…), la palabra de tipo se ignora ("Falcons **por nodo**" no busca ningún nodo).
2. **Sin palabra de tipo.** Se buscan en el texto todos los nombres normalizados del catálogo (y los códigos de subestación), **del más largo al más corto**, como palabras completas.
3. **Refinamiento por jerarquía [DC-11].** Si se nombran un lugar y uno de sus ancestros ("circuito CTO 1 de la subestación S/E NORTE 1"), se quedan solo los candidatos que cuelgan de ese ancestro, y el ancestro se descarta porque el lugar más específico lo contiene.
4. **Resultado:**
   - Ningún lugar mencionado → el área es **todo el alcance del usuario** y la respuesta lo dice ("en toda tu red asignada").
   - Exactamente uno → esa es el área.
   - Varios lugares distintos → no se consulta nada; se responde con una pregunta de aclaración y un chip por cada opción (máximo 4, el límite de `suggestions`) [DC-03].
   - Hay palabra de tipo con un valor que **no** coincide con nada del catálogo → "No encontré la subestación «X» en tu red asignada." y chips de ayuda. **El mismo mensaje** se da si el lugar existe pero está fuera del alcance: nunca se revela que existe (F-86) [REQ].

### 5.3 Del lugar a los nodos

`nodesOfArea(area, scope)` devuelve la lista de `node.name` del área **intersectada con el alcance**:
- `ZONE` → nodos de circuitos de subestaciones de esa zona.
- `SUBSTATION` → nodos de circuitos de esa subestación.
- `CIRCUIT` → nodos con ese `circuit_id`.
- `NODE` → ese nodo.
- Sin lugar → todos los nodos del alcance.

Como el catálogo ya trae, por cada nodo del alcance, su circuito, subestación y zona, `nodesOfArea` es un filtro en memoria sobre él: no hace otra consulta y no puede salirse del alcance.

Para fallas y aperturas se usa además `HistoryService.resolveArea(scope, selección)` con el id del lugar (V5). Así se aplica también el alcance por **dispositivo** (`fuses` autorizados), igual que en el análisis histórico.

---

## 6. Paso 4 y 5 · Periodo y manejadores

### 6.1 Periodo (solo para `FALLAS_PERIODO` y `APERTURAS_PERIODO`)

Siempre en hora de Colombia (`America/Bogota`). `now` es el reloj del servidor.

| Texto | Desde | Hasta |
| --- | --- | --- |
| (nada), `hoy` | hoy 00:00 | `now` |
| `ayer` | ayer 00:00 | hoy 00:00 |
| `esta semana`, `de la semana` | lunes de esta semana 00:00 | `now` |
| `ultima semana`, `ultimos 7 dias` | `now` − 7 d | `now` |
| `este mes`, `del mes` | día 1 del mes 00:00 | `now` |
| `ultimo mes`, `ultimos 30 dias` | `now` − 30 d | `now` |
| `ultimos N dias` (N de 1 a 90) | `now` − N d | `now` |
| `ultimas N horas` (N de 1 a 72) | `now` − N h | `now` |

Un N fuera de rango → el asistente responde que solo consulta hasta 90 días o 72 horas y no consulta nada [DC-07].

### 6.2 Definiciones

| Concepto | Definición |
| --- | --- |
| Falcon instalado | Un `hw_id` distinto en `fuses.current_hw_id` (no nulo), es decir, un Falcon **asignado** [INACT DI-04]. |
| Nodo del Falcon | `fuses.fuses_set_id → fuses_sets.node_id → nodes`. |
| Nodo con Falcon | Nodo con al menos un Falcon instalado. |
| Falla | Una falla de fusible agrupada y clasificada con las reglas de F-48 a F-50, **que empieza en el periodo**: exactamente las que cuenta la serie del análisis histórico (`HistoryService.fuseFaultsStartedIn`) [REQ F-85] [DC-12]. |
| Apertura | Una apertura individual de fusible (`FuseFault.openings`) de esas fallas. Una falla trifásica son 3 aperturas. |
| Falcon inactivo | El que `InactiveDevicesService` marca como inactivo **ahora** [INACT RN-I05]. |

### 6.3 Única consulta nueva (`chat-devices.sql.ts`)

```sql
-- Falcons asignados por nodo, solo en los nodos dados (ya filtrados por alcance y área).
SELECT n.name           AS node_name,
       c.name           AS circuit_name,
       s.name           AS substation_name,
       f.custom_id      AS fuse_custom_id,
       f.current_hw_id  AS hw_id
FROM   public.fuses f
JOIN   public.fuses_sets fs ON fs.id = f.fuses_set_id
JOIN   public.nodes n       ON n.name = fs.node_id
JOIN   public.circuits c    ON c.id = n.circuit_id
JOIN   public.substations s ON s.id = c.substation_id
WHERE  f.current_hw_id IS NOT NULL
  AND  n.name = ANY($1::text[])
ORDER  BY n.name, f.custom_id;
```

- Solo `SELECT`. Los nombres de columnas se verifican contra la BD en la revisión de viabilidad (sección 11, paso V2).
- Los tres manejadores de Falcons (6.4 a 6.6) y el Excel usan esta misma consulta; el conteo se hace en memoria (`hw_id` distintos, nodos distintos). Así las tres respuestas son coherentes entre sí.

### 6.4 Manejadores

| Intención | Llama a | Respuesta (texto + tabla) |
| --- | --- | --- |
| `CONTAR_DISPOSITIVOS` | `falconsOfNodes(nodes)` | "Hay **N** Falcons instalados en el circuito CIR-07." Sin tabla. Si N > 0, chip "Ver el listado". |
| `CONTAR_NODOS_CON_DISPOSITIVO` | `falconsOfNodes(nodes)` | "Hay **M** nodos con al menos un Falcon en la zona Anillo 04 (de T nodos en total)." Sin tabla. |
| `LISTAR_DISPOSITIVOS` | `falconsOfNodes(nodes)` | "Estos son los **N** Falcons instalados en …". Tabla: Falcon (`hw_id`), Fusible, Nodo, Circuito. Máximo **50** filas en el chat; si hay más: "Se muestran 50 de N. Descarga el Excel para ver todos." y botón de descarga [DC-02]. |
| `EXCEL_DISPOSITIVOS_POR_NODO` | `falconsOfNodes(nodes)` | "Aquí está el Excel con la cantidad de Falcons por nodo en … (M nodos, N Falcons)." + `download`. Sin tabla. |
| `DISPOSITIVOS_INACTIVOS` | `InactiveDevicesService.inactiveDevices(scope)` filtrado a `device_type = FALCON`, a los que hoy están inactivos y a los `nodes` del área | "Hay **K** Falcons inactivos en …". Tabla: Falcon, Nodo, Circuito, Último dato (hora Colombia), Sin datos hace. Mismo orden que el servicio (más antiguo primero) [INACT RN-I05]. Máximo 50 filas. |
| `FALLAS_PERIODO` | `HistoryService.resolveArea` + `HistoryService.fuseFaultsStartedIn(area, { from, to, asOf: now })` | "Hoy hubo **F** fallas en …" + resumen por clasificación (monofásica, bifásica, trifásica). Tabla: Inicio, Nodo, Circuito, Clasificación, Duración (o "Activa"). Máximo 50 filas, las más recientes primero. |
| `APERTURAS_PERIODO` | los mismos | "Hoy hubo **A** aperturas de fusible en … (agrupadas en F fallas)." Sin tabla. |
| `SOLICITUD_ESCRITURA` | nada | "Solo puedo consultar información; no puedo borrar, cambiar ni agregar datos." [REQ F-87] |
| `AYUDA` | nada | Texto con lo que sabe responder + los chips de la sección 8. |
| `NO_ENTENDIDO` | nada | "No entendí la pregunta. Puedes probar con alguna de estas:" + chips. |

Reglas comunes:
- **Siempre con el alcance:** todo manejador recibe solo `nodes` ya intersectados con el alcance (5.3). El conteo de la respuesta se hace sobre ese mismo conjunto (RF-IA-06, F-86).
- **Sin datos ≠ cero:** si la consulta de un periodo no encuentra telemetría ni eventos en el área, la respuesta dice "No hay datos registrados para … en ese periodo" y **no** escribe "0 fallas" [REQ F-88, RF-IA-07] [DC-08]. Si hay datos pero ninguna falla, sí dice "No hubo fallas".
- **Siempre declara qué consultó:** cada respuesta con cifras rellena `scope_label` y, si aplica, `range` (sección 7) [REQ RF-IA-08].
- **Solo lectura:** el módulo no tiene ningún `INSERT`, `UPDATE` ni `DELETE` [REQ F-87].
- Para saber si hay datos (regla `NO_DATA`) se usa una segunda consulta mínima de solo lectura, `AREA_HAS_RECORDS_SQL` en `chat-devices.sql.ts`: ¿existe algún registro de `falcon_values` o de `alarms` de los fusibles del área en `[from, to)`? [DC-13]

### 6.5 Excel de Falcons por nodo

`GET /chat/export/devices-by-node?device=&zone_id=&substation_id=&circuit_id=&node=` (`device`: 13.1)
- Mismo `AuthGuard` y mismo alcance. Un id fuera del alcance → archivo con encabezado y **cero** filas, nunca un error que revele que existe (F-80, F-86).
- Hoja "Reporte" (Campo, Valor): el encabezado como el resto de exportaciones: solicitado por, fecha y hora de generación, área consultada (F-78), y los totales de nodos con Falcon y Falcons.
- Hoja "Falcons por nodo": Nodo, Circuito, Subestación, Cantidad de Falcons. Ordenada por Nodo.
- Hoja "Detalle": Nodo, Fusible, Falcon.
- Se escribe con el mismo escritor SpreadsheetML + `fflate` de `faults/report/report-xlsx.ts`. Si su función de bajo nivel (tablas → libro) no es reutilizable, se extrae a un helper común en lugar de copiarla [DC-09].
- `Content-Type`: `XLSX_CONTENT_TYPE`. Nombre: `falcons-por-nodo-<area>-<AAAAMMDD-HHmm>.xlsx`.

---

## 7. Contrato back → front

### 7.1 Pregunta

```http
POST /chat
Authorization: Bearer <token>
Content-Type: application/json

{ "message": "¿Cuántos falcons hay en el circuito cir-07?" }
```

- `message`: texto de 1 a 300 caracteres (después de quitar espacios). Fuera de eso → `400`.
- Siempre responde `200` con un `ChatAnswerDto`, aunque no entienda la pregunta (eso es `intent = NO_ENTENDIDO`, no un error).

### 7.2 Respuesta

```json
{
  "generated_at": "2026-12-14T09:12:00-05:00",
  "intent": "LISTAR_DISPOSITIVOS",
  "status": "OK",
  "text": "Estos son los 3 Falcons instalados en el circuito CIR-07.",
  "scope_label": "Circuito CIR-07",
  "range": null,
  "table": {
    "columns": ["Falcon", "Fusible", "Nodo", "Circuito"],
    "rows": [
      ["FAL0000981", "0000226153-A-R", "0000226153", "CIR-07"],
      ["FAL0000982", "0000226153-A-S", "0000226153", "CIR-07"],
      ["FAL0000990", "0000226170-A-R", "0000226170", "CIR-07"]
    ],
    "total": 3,
    "truncated": false
  },
  "node_names": ["0000226153", "0000226170"],
  "download": null,
  "suggestions": ["¿Qué Falcons están inactivos en el circuito CIR-07?", "Dame el Excel con la cantidad de Falcons por nodo en el circuito CIR-07"]
}
```

| Campo | Regla |
| --- | --- |
| `intent` | Una de las 11 intenciones de las secciones 1 y 4. |
| `status` | `OK` (respondió con datos) · `NO_DATA` (F-88) · `NEEDS_CLARIFICATION` (varios lugares o lugar no encontrado) · `NOT_UNDERSTOOD` · `REFUSED` (escritura). |
| `text` | Siempre en español. El front lo muestra tal cual. |
| `scope_label` | "Toda tu red asignada", "Zona Anillo 04", "Subestación SUB-01", "Circuito CIR-07" o "Nodo 0000226153". `null` solo en `AYUDA`, `NO_ENTENDIDO` y `REFUSED`. |
| `range` | `{ "from": ISO, "to": ISO, "label": "Hoy" }` en fallas y aperturas; `null` en el resto. |
| `table` | Opcional. Las celdas ya vienen formateadas como texto (fechas en hora de Colombia). `truncated = true` si `total` > filas. |
| `node_names` | Nodos que aparecen en la respuesta (para el botón del mapa en una versión futura). |
| `download` | `{ "path": "/chat/export/devices-by-node?device=falcon&circuit_id=7", "filename": "falcons-por-nodo-CIR-07.xlsx" }` o `null`. |
| `suggestions` | De 0 a 4 textos; el front los muestra como chips y, al pulsarlos, los envía como pregunta. |

---

## 8. Reglas del frontend (`features/chatbot`)

| ID | Regla | Ref. |
| --- | --- | --- |
| FE-C01 | `ChatbotWindow` deja de ser vista previa: se quitan el ejemplo fijo y el texto `preview`, y el botón de enviar se activa cuando hay texto. | RF-IA-01 |
| FE-C02 | Los mensajes viven en el estado del componente (solo la sesión actual). Al cerrar la sesión se pierden. No se guarda nada en `localStorage`. | DC-04 |
| FE-C03 | Enviar con el botón o con Enter (Shift+Enter hace salto de línea). Mientras espera, se muestra un indicador "Consultando…" y se bloquea el envío. | — |
| FE-C04 | La llamada usa el cliente de `services/http` (con el token) mediante una `useMutation` de React Query. | — |
| FE-C05 | Cada respuesta se dibuja como en la Figura 8 del Anexo: texto, tabla si la hay, y debajo una nota pequeña con `scope_label` y `range.label`. | RF-IA-08 |
| FE-C06 | Si hay `download`, se muestra el botón "Descargar Excel". La descarga se hace con `fetch` + token, se crea un `Blob` y se descarga con su `filename`. Nunca con un enlace sin autenticación. | — |
| FE-C07 | Al abrir la ventana vacía se muestran el saludo y 6 chips iniciales, mitad de Falcon y mitad de SMAC (v1.4, 13.4): "¿Cuántos Falcons hay en mi red?", "¿Cuántos SMAC hay en mi red?", "¿Qué dispositivos están inactivos?", "¿Qué fallas hubo hoy?", "¿Qué transformadores tuvieron sobrecarga hoy?", "¿Qué alarmas de fase hubo hoy?". | Anexo 5.3 |
| FE-C08 | Las `suggestions` de cada respuesta se muestran como chips debajo de ella; pulsar un chip envía su texto. | Anexo 5.3 |
| FE-C09 | Si la llamada falla (red o 5xx), se muestra en una burbuja "No pude consultar en este momento. Intenta de nuevo." y el texto del usuario se conserva en el campo. | — |
| FE-C10 | El front **no** interpreta preguntas ni calcula cifras: solo envía el texto y dibuja la respuesta. | — |
| FE-C11 | Los textos de la interfaz (botones, placeholder, error) van por i18n en el espacio `chatbot`. Las respuestas llegan en español desde el backend. | F-81, F-99 |
| FE-C12 | La lista de mensajes hace scroll automático al último. | — |

---

## 9. Criterios de aceptación

**Convenciones:** `now` se inyecta. **U** = test unitario de lógica pura · **BE** = test del servicio o endpoint con datos del generador o fixtures · **FE** = test de componente (Vitest).

### 9.1 Normalización y enrutamiento (U)

| CA | Given / When / Then |
| --- | --- |
| CA-CHAT-01 | `normalize("¿Cuántos FALCONS hay en el Circuito CIR-07?")` = `"cuantos falcons hay en el circuito cir7"`. |
| CA-CHAT-02 | Las 8 preguntas de la sección 1, escritas tal cual, dan la intención indicada en su fila. |
| CA-CHAT-03 | Las mismas 8 preguntas en MAYÚSCULAS, sin tildes y sin signos dan la misma intención. |
| CA-CHAT-04 | Tabla de variantes (un caso por fila en un `it.each`): "falcons en el circuito 7" → `CONTAR_DISPOSITIVOS` · "cuales falcons hay en sub-01" → `LISTAR_DISPOSITIVOS` · "cuantos falcons estan inactivos" → `DISPOSITIVOS_INACTIVOS` · "falcons sin reportar" → `DISPOSITIVOS_INACTIVOS` · "exportar falcons por nodo" → `EXCEL_DISPOSITIVOS_POR_NODO` · "cuantos fusibles se abrieron ayer" → `APERTURAS_PERIODO` · "hubo eventos esta semana" → `FALLAS_PERIODO` · "cuantos nodos tienen falcon" → `CONTAR_NODOS_CON_DISPOSITIVO`. |
| CA-CHAT-05 | "borra los falcons del circuito 7" → `SOLICITUD_ESCRITURA`; no se llama a ningún servicio de datos. (F-87) |
| CA-CHAT-06 | "hola, como esta el clima" → `NO_ENTENDIDO`, con 4 sugerencias. |

### 9.2 Lugar y periodo (U)

| CA | Given / When / Then |
| --- | --- |
| CA-CHAT-07 | Con el catálogo {CIR-07, CIR-02, SUB-01, Anillo 04}: "circuito 7", "cir-07", "CIR07" y "circuito cir 07" resuelven a CIR-07. |
| CA-CHAT-08 | "en la zona anillo 4" resuelve a Anillo 04; "subestacion sub-01" a SUB-01. |
| CA-CHAT-08b | Con el catálogo del generador (circuitos `CTO 1` en S/E NORTE 1, S/E NORTE 2 y S/E SUR 3): "circuito 1" → `NEEDS_CLARIFICATION` con 3 opciones; "circuito CTO 1 de la subestación S/E NORTE 1" → ese único circuito; "s/e norte 2" y "sub-n-002" → S/E NORTE 2; "cuantos fusibles se abrieron ayer" no busca ninguna subestación. |
| CA-CHAT-09 | Sin ningún lugar en el texto, el área es "Toda tu red asignada". |
| CA-CHAT-10 | "falcons en cir-07 y cir-02" → `status = NEEDS_CLARIFICATION`, con un chip por circuito. |
| CA-CHAT-11 | "falcons en el circuito 99" (no existe) → `NEEDS_CLARIFICATION` con "No encontré el circuito «99» en tu red asignada." |
| CA-CHAT-12 | Con `now` = 2026-12-14 09:00 Bogotá: (nada) → 14/12 00:00 a 09:00 · "ayer" → 13/12 00:00 a 14/12 00:00 · "ultimos 3 dias" → 11/12 09:00 a 14/12 09:00 · "ultimos 200 dias" → no consulta y explica el límite. |

### 9.3 Respuestas y datos (BE)

| CA | Given / When / Then | Ref. |
| --- | --- | --- |
| CA-CHAT-13 | Dado un circuito con 3 nodos y 7 Falcons asignados (uno de ellos sin `current_hw_id`), cuando se pregunta "¿cuántos falcons hay en el circuito X?", entonces la respuesta dice 6 y `scope_label` = "Circuito X". | F-82, F-84 |
| CA-CHAT-14 | En el mismo caso, "¿cuántos nodos con falcon hay en el circuito X?" dice 3, y el listado tiene 6 filas con los mismos `hw_id` que cuenta CA-CHAT-13. | coherencia |
| CA-CHAT-15 | Dado un usuario asignado solo al circuito A, cuando pregunta por el circuito B (que existe), entonces recibe el mismo texto que para un circuito inexistente (CA-CHAT-11). | F-86 |
| CA-CHAT-16 | Dado un usuario asignado solo al circuito A, cuando pregunta "¿cuántos falcons hay?" sin lugar, entonces el número cuenta solo los de A. | RF-IA-06 |
| CA-CHAT-17 | Dado un Falcon con un hueco de 10 h inducido por el generador en el circuito X, cuando se pregunta "¿qué falcons están inactivos en el circuito X?", entonces aparece en la tabla, en el mismo orden que en la lista de inactivos del monitoreo. | INACT, F-95 |
| CA-CHAT-18 | Dado un día con 2 aperturas del mismo `fuses_set` separadas 2 min y 1 apertura en otro nodo, cuando se pregunta "¿cuántas aperturas hubo hoy?", entonces dice 3 aperturas agrupadas en 2 fallas, igual que los indicadores del análisis histórico para el mismo día y área. | F-85 |
| CA-CHAT-19 | Dado un periodo sin ningún registro en el área, cuando se pregunta por sus fallas, entonces `status = NO_DATA` y el texto no contiene ningún número de fallas. | F-88 |
| CA-CHAT-20 | Dado un circuito con 80 Falcons, cuando se pide el listado, entonces la tabla tiene 50 filas, `total = 80`, `truncated = true` y hay `download`. | DC-02 |
| CA-CHAT-21 | Cuando se descarga el Excel de un circuito, entonces la hoja "Falcons por nodo" suma el mismo total que CA-CHAT-13 y el encabezado muestra usuario, fecha y área. | F-78 |
| CA-CHAT-22 | Cuando un usuario sin alcance sobre el circuito B pide el Excel con `circuit_id = B`, entonces recibe un archivo válido con cero filas. | F-80, F-86 |
| CA-CHAT-23 | `POST /chat` sin token → `401`; con `message` vacío o de más de 300 caracteres → `400`. | — |
| CA-CHAT-24 | Revisión de código o test con un repositorio espía: el módulo `chat` no ejecuta ningún `INSERT`, `UPDATE` ni `DELETE`. | F-87 |

### 9.4 Frontend (FE)

| CA | Given / When / Then |
| --- | --- |
| CA-CHAT-FE-01 | Al abrir la ventana se ven el saludo y los 6 chips iniciales (FE-C07); ya no aparece el texto de vista previa. |
| CA-CHAT-FE-02 | Al escribir y pulsar Enter se envía `POST /chat`, se ve la burbuja del usuario, luego "Consultando…" y luego la respuesta. |
| CA-CHAT-FE-03 | Una respuesta con `table` se dibuja como tabla, con la nota de `scope_label` y `range.label` debajo. |
| CA-CHAT-FE-04 | Una respuesta con `download` muestra "Descargar Excel"; al pulsarlo se pide el archivo con el token. |
| CA-CHAT-FE-05 | Al pulsar un chip se envía su texto como pregunta. |
| CA-CHAT-FE-06 | Si la API falla, aparece el mensaje de error y el texto escrito sigue en el campo. |

---

## 10. Trazabilidad en los tests

- Backend (Jest): `it('[CA-CHAT-04] variantes de enrutamiento', ...)`, con `it.each` sobre la tabla de frases. Archivos: `chat-text.spec.ts`, `chat-intents.spec.ts`, `chat-area.spec.ts`, `chat-period.spec.ts`, `chat.service.spec.ts`, `chat.controller.spec.ts`.
- Frontend (Vitest): `ChatbotWindow.test.tsx` se actualiza (el test actual comprueba la vista previa y dejará de ser válido).
- **Archivo de frases** `chat-phrases.fixture.ts`: lista `{ frase, intención esperada }` que crece cada vez que alguien encuentra una pregunta mal entendida. Es la red de seguridad de las reglas.

---

## 11. Plan de trabajo (6 horas)

### 11.1 Revisión de viabilidad · 0:00 – 0:30 (decide si se hace)

| Paso | Qué comprobar | Si falla |
| --- | --- | --- |
| V1 | Cómo se llaman de verdad los circuitos, subestaciones y zonas en la BD del generador (¿`CIR-07`? ¿`Circuito 7`?) y si las subestaciones tienen `zone_id`. | Ajustar 5.1 y CA-CHAT-07/08. No bloquea. |
| V2 | Que la consulta de 6.3 corre y devuelve filas (nombres de columnas de `fuses`, `fuses_sets`, `nodes`). | Ajustar el SQL. No bloquea. |
| V3 | Qué trae `FaultIndicatorsResponseDto`: ¿total de aperturas? ¿total de fallas? ¿lista de fallas con nodo y clasificación? | Sin lista → `FALLAS_PERIODO` sin tabla. Sin totales → **bloquea** fallas y aperturas. |
| V4 | Que `InactiveDevicesService.inactiveDevices` permite saber qué Falcons están inactivos **ahora** (no solo en la ventana). | Si no → inactivos en v1.0 = los que el servicio devuelve en las últimas 24 h, documentado como DC. |
| V5 | Si existe una función que convierta un área (zona, subestación, circuito) en nodos con alcance (`HistoryService.resolveArea` o similar). | Si no → escribir `nodesOfArea` (≈30 min más). |
| V6 | Si el escritor de `report-xlsx.ts` se puede usar con otras tablas. | Si no → extraer helper (≈20 min más). |

#### 11.1.1 Resultados (14 dic 2026)

| Paso | Resultado | Efecto en el spec |
| --- | --- | --- |
| V1 | Zonas `North Ring 01`, `South Ring 01`; subestaciones `S/E NORTE 1` (código `SUB-N-001`) y otras, con `zone_id`; circuitos `CTO 1`, `CTO 2` **repetidos** en cada subestación. | Normalización (3), palabras de tipo y refinamiento por jerarquía (5.1, 5.2), DC-10, DC-11, CA-CHAT-08b. |
| V2 | La consulta de 6.3 corre tal cual: 165 Falcons asignados en 50 nodos. | Ninguno. |
| V3 | El DTO trae `total_faults` y `longest_faults` (lista con nodo y clasificación), pero **no** las aperturas individuales. `HistoryService.fuseFaultsStartedIn` sí las trae (`openings`). | Fallas y aperturas salen de `HistoryService` (6.2, 6.4), DC-12. No bloquea. |
| V4 | `InactiveDeviceDto.inactive_now` existe. | Ninguno. |
| V5 | Existe `HistoryService.resolveArea` (con alcance por dispositivo) y el catálogo basta para `nodesOfArea`. | 5.3. |
| V6 | `report-xlsx.ts` exporta `worksheetXml`, pero el libro está atado al reporte histórico. | Se extrae `xlsxWorkbook(tables)` (DC-09). |

**Decisión:** se hace la historia.

**Regla de corte:** si V3 bloquea y además V5 y V6 suman más de 1 h extra, **no se hace la historia** en este plazo. Se deja este spec listo para la siguiente iteración.

### 11.2 Ejecución

| Bloque | Tiempo | Tarea | Hecho cuando |
| --- | --- | --- | --- |
| B1 | 0:30 – 1:15 | `chat-text.ts`, `chat-intents.ts`, `chat-period.ts` + sus tests (lógica pura, sin BD) | CA-CHAT-01 a 06 y 12 en verde |
| B2 | 1:15 – 2:00 | `chat-area.ts`: carga del catálogo con alcance, coincidencia, `nodesOfArea` + tests | CA-CHAT-07 a 11 en verde |
| B3 | 2:00 – 3:00 | `chat-falcons.sql.ts`, manejadores de Falcons (contar, nodos, listar, inactivos), `chat-messages.ts`, `ChatService`, `ChatController`, `ChatModule` en `AppModule` | CA-CHAT-13 a 17, 23 en verde; probado en Swagger |
| B4 | 3:00 – 3:40 | Manejadores de fallas y aperturas con `indicatorsForArea` + regla de `NO_DATA` | CA-CHAT-18, 19 en verde |
| B5 | 3:40 – 4:10 | Endpoint del Excel reutilizando el escritor XLSX | CA-CHAT-20 a 22 en verde |
| B6 | 4:10 – 5:15 | Frontend: estado de mensajes, `useMutation`, tabla, nota de alcance, chips, descarga, i18n; actualizar `ChatbotWindow.test.tsx` | CA-CHAT-FE-01 a 06 en verde |
| B7 | 5:15 – 5:45 | Prueba manual con 25 frases reales (las 8 + variantes de compañeros). Cada fallo se agrega a `chat-phrases.fixture.ts` y se corrige la tabla de reglas | Fixture en verde |
| B8 | 5:45 – 6:00 | Margen, lint, documentación en Swagger | — |

**Si el tiempo se acaba**, se recorta en este orden (de lo primero que se quita a lo último): Excel (B5) → tabla de `FALLAS_PERIODO` (solo totales) → chips de `suggestions` por respuesta (quedan solo los iniciales). Lo mínimo que se entrega: las intenciones de Falcons e inactivos funcionando de punta a punta.

### 11.3 Cómo pedírselo a Claude Code

Un bloque por sesión, siempre citando el spec:

1. "Lee `SPEC-CHAT` secciones 3, 4 y 6.1. Implementa `chat-text.ts`, `chat-intents.ts` y `chat-period.ts` en `backend/src/chat/` como funciones puras, con los tests de CA-CHAT-01 a 06 y 12. No toques nada más."
2. "Lee `SPEC-CHAT` sección 5. Antes de escribir código, busca si ya existe algo como `resolveArea` en `history/`. Luego implementa `chat-area.ts` con los tests CA-CHAT-07 a 11."
3. "Lee `SPEC-CHAT` secciones 6.2 a 6.4 y 7. Crea el módulo, el servicio y el controlador. Reutiliza `InactiveDevicesService`, `FaultIndicatorsService` y `ScopeService`; no escribas SQL nuevo salvo el de 6.3."
4. Igual con B5 y B6.

Después de cada bloque: correr `npm test` del módulo y revisar el diff antes de seguir.

---

## 12. Decisiones y puntos abiertos

### 12.1 Decisiones de este spec

| ID | Decisión | Justificación |
| --- | --- | --- |
| DC-01 | Intención por reglas ordenadas, gana la primera; sin puntajes ni IA. | Predecible, fácil de probar y cabe en el plazo. RF-IA exige consultas predefinidas. |
| DC-02 | Máximo 50 filas por tabla en el chat; el resto, por Excel. | Una tabla larga no se lee en una ventana de 22 rem. |
| DC-03 | Si hay más de un lugar en la pregunta, el asistente pregunta en lugar de adivinar o sumar. | Evita respuestas equivocadas sin que el usuario lo note (F-88). |
| DC-04 | Sin memoria entre mensajes: "¿y en el circuito 2?" no hereda la intención anterior. | Simplicidad. Los chips de sugerencia cubren el caso más común. |
| DC-05 | Catálogo de lugares en caché 60 s por usuario. | Evita cargarlo en cada mensaje; un cambio de alcance se ve en 1 min como máximo. |
| DC-06 | Los nombres de nodo se comparan completos, con sus ceros. | Son identificadores largos (`0000226153`); quitar ceros podría confundir dos nodos. |
| DC-07 | Límite de 90 días u 72 horas en los periodos del chat. | Mantiene las consultas rápidas; para rangos largos está el análisis histórico. |
| DC-08 | `NO_DATA` cuando el área no tiene ningún registro en el periodo; "No hubo fallas" cuando hay registros pero ninguna falla. | F-88: no confundir falta de datos con cero. |
| DC-09 | El Excel reutiliza el escritor de `report-xlsx.ts` (o un helper extraído de él), no una librería nueva. | Una sola forma de generar XLSX en el proyecto. |
| DC-10 | `se` no es palabra de tipo; las subestaciones se encuentran por nombre (`s/e norte 1`), código (`sub-n-001`) o con `subestacion`/`sub`. | "se" aparece en frases normales ("se abrieron") y generaría falsos "no encontré la subestación". |
| DC-11 | Un circuito se muestra con su subestación y se desambigua por jerarquía ("CTO 1 de S/E NORTE 1"). Las sugerencias de aclaración usan esa forma, así que pulsarlas siempre resuelve a un solo lugar. | Los nombres de circuito se repiten entre subestaciones (V1). |
| DC-12 | Fallas y aperturas = fallas que **empiezan** en el periodo (`HistoryService.fuseFaultsStartedIn`), no las que se solapan con él. | Es la única fuente que da aperturas y fallas juntas, y coincide con la serie del análisis histórico (F-85). Una falla abierta ayer y aún activa no es "una falla de hoy". |
| DC-13 | Consultas auxiliares de solo lectura en `chat-devices.sql.ts`, además de la de 6.3: `AREA_HAS_RECORDS_SQL` (`SELECT EXISTS`, distingue "sin datos" de "cero"), `CATALOG_SQL` (ancestros de los nodos del alcance, 5.1) y `FUSE_SET_NODES_SQL` (nodo de cada `fuses_set` de una falla, para la tabla). | F-88 exige no confundir sin datos con cero; las otras dos solo traducen ids que los servicios existentes no exponen. |
| DC-14 | Con "dispositivos" o "equipos" (o sin tipo) se responde por Falcons y SMAC, cada uno con su cifra. | Son dispositivos distintos (fusibles y transformadores); sumarlos sin separar daría una cifra que no corresponde a ninguna vista. |
| DC-15 | Alarmas de fase del periodo = las que se solapan con él (activas que empezaron antes y resueltas dentro). | Reutiliza `activeFaults` y `resolvedSourceAlarms` sin SQL nuevo; una alarma que sigue activa sí es "de hoy". |

### 12.2 Puntos abiertos

| ID | Punto | Estado |
| --- | --- | --- |
| P-01 | ¿"Falcon instalado" incluye los Falcon desasignados que siguen en `devices`? Este spec dice que no (solo `current_hw_id`). | Validar con el equipo |
| P-02 | ¿Cómo debe responder "fallas de hoy": solo de fusible, o también ausencias de tensión y alarmas SMAC? v1.0 = solo fallas de fusible agrupadas. | Validar con Colbits |
| P-03 | Botón "Ver en el mapa" (F-89, RF-IA-08) usando `node_names`. | P2, siguiente iteración |
| P-04 | Tolerancia a errores de escritura en nombres (distancia de Levenshtein ≤ 2 con `fastest-levenshtein`). | P2 |
| P-05 | Agregar las consultas de RF-IA-02 restantes y RF-IA-03 como nuevas filas de la tabla 4.2. | Backlog |

---

## 13. Extensión v1.3 · SMAC y alarmas de transformador

### 13.1 Tipo de dispositivo (paso 2b, `chat-device.ts`, lógica pura)

Las intenciones de dispositivo (`CONTAR_DISPOSITIVOS`, `CONTAR_NODOS_CON_DISPOSITIVO`, `LISTAR_DISPOSITIVOS`, `EXCEL_DISPOSITIVOS_POR_NODO`, `DISPOSITIVOS_INACTIVOS`) se responden para el tipo que nombra la pregunta:

| El texto contiene | Tipo |
| --- | --- |
| `falcon` y ninguna palabra de SMAC | `FALCON` |
| `smac`, `transformador` o `trafo` y no `falcon` | `SMAC` |
| las dos, o solo `dispositiv`/`equipo`, o ninguna | `ALL` (Falcons y SMAC por separado) [DC-14] |

- SMAC instalado = `trafos.current_hw_id` no nulo, igual que en `InactiveDevicesService` y en la cobertura de datos. Nodo del SMAC = `trafos.node_id`.
- Con `ALL`, cada cifra se da por tipo: "Hay **165** Falcons y **15** SMAC instalados en …". Nunca se suman Falcons y SMAC en una sola cifra sin decir cuántos son de cada tipo.
- La consulta de 6.3 pasa a ser `DEVICES_BY_NODE_SQL`: la misma de Falcons unida (`UNION ALL`) a la de SMAC, con una columna `kind`; `$2` dice qué tipos leer. Conteo, nodos, listado y Excel siguen saliendo de una sola lectura.
- Inactivos: el mismo `InactiveDevicesService`, filtrado por el tipo pedido (umbral de SMAC: `SMAC_INACTIVITY_HOURS`).
- Excel: `GET /chat/export/devices-by-node?device=falcon|smac|all&…` (por defecto `all`). Hojas: "Reporte"; "Falcons por nodo", "SMAC por nodo" o "Dispositivos por nodo" (una columna de cantidad por tipo); "Detalle" (Nodo, Tipo, Elemento, Dispositivo). Nombre: `<falcons|smac|dispositivos>-por-nodo-<area>-<AAAAMMDD-HHmm>.xlsx`.

### 13.2 Preguntas nuevas de transformador (RF-IA-03, P-02)

Las tres llevan lugar y periodo (6.1), y se responden solo con servicios existentes, dentro del alcance (para sobrecarga y desbalance, el alcance por dispositivo de `HistoryService.resolveTransformerArea`).

| Intención | Pregunta de ejemplo | Llama a | Respuesta |
| --- | --- | --- | --- |
| `SOBRECARGA_PERIODO` | ¿Qué transformadores tuvieron sobrecarga hoy? | `HistoryService.transformerIndicators` (los mismos números del análisis histórico de transformadores, F-71) | "Hoy **K** de T transformadores tuvieron sobrecarga (carga mayor que X %) en …". Tabla: Transformador, Nodo, Circuito, Carga máx., Lecturas sobre el umbral; mayor carga primero. |
| `DESBALANCE_PERIODO` | ¿Hubo desbalance ayer en la S/E NORTE 1? | el mismo | "Ayer **K** de T transformadores tuvieron desbalance (tensión mayor que X % o corriente mayor que Y %) en …". El umbral de corriente se omite si no está configurado. Tabla: Transformador, Nodo, Circuito, VUF máx., CUF máx., Lecturas sobre el umbral. |
| `ALARMAS_FASE_PERIODO` | ¿Qué alarmas de fase hubo esta semana? | `ActiveFaultsService.activeFaults` (activas) + `ActiveFaultsService.resolvedSourceAlarms(scope, from)` (resueltas), tipos `PHASE_LOSS` y `PHASE_OUT_OF_RANGE` | "Esta semana hubo **N** alarmas de fase en …: A de pérdida de fase y B fuera de rango (C activas)." Tabla: Inicio, Transformador, Nodo, Circuito, Alarma, Canal, Duración (o "Activa"); las más recientes primero. |

- Una alarma de fase es del periodo si se **solapa** con él: empezó antes del fin del periodo y sigue activa o se resolvió después de su inicio. Es la misma regla con la que la lista de alarmas resueltas del monitoreo cuenta un episodio [DC-15].
- Sobrecarga y desbalance cuentan **lecturas** por encima del umbral (`exceedances`), como el análisis histórico; un transformador "tuvo sobrecarga" si tiene al menos una.
- **Sin datos ≠ cero (F-88):** si los SMAC del área no tienen ninguna lectura en el periodo (`summary.reading_count = 0`) y no hay alarmas, la respuesta es `NO_DATA`.
- Los umbrales se leen de la respuesta del servicio (`thresholds`), nunca se fijan en el chat.

### 13.3 Criterios de aceptación

| CA | Given / When / Then |
| --- | --- |
| CA-CHAT-25 | (U) "¿cuántos smac hay?" → `CONTAR_DISPOSITIVOS` y tipo `SMAC`; "¿cuántos falcons hay?" → `FALCON`; "¿cuántos dispositivos hay?" y "falcons y smac" → `ALL`. |
| CA-CHAT-26 | (U) "¿qué transformadores tuvieron sobrecarga hoy?" → `SOBRECARGA_PERIODO`; "¿hubo desbalance ayer?" → `DESBALANCE_PERIODO`; "alarmas de fase de esta semana" → `ALARMAS_FASE_PERIODO`; "¿qué fallas hubo en la fase R?" → `FALLAS_PERIODO`. |
| CA-CHAT-27 | (BE) Con 2 SMAC en el circuito X, "¿cuántos smac hay en el circuito X?" dice 2; "¿cuántos dispositivos hay…?" da Falcons y SMAC por separado; el listado de SMAC tiene 2 filas con su transformador. |
| CA-CHAT-28 | (BE) "¿qué smac están inactivos?" lista solo los SMAC inactivos ahora, en el orden del monitoreo. |
| CA-CHAT-29 | (BE) Con un transformador con 3 lecturas sobre el umbral de carga y otro sin ninguna, "sobrecarga hoy" dice 1 de 2, con la carga máxima, y llama al servicio con el periodo y el lugar. |
| CA-CHAT-30 | (BE) Desbalance: cuenta un transformador si supera el umbral de tensión o el de corriente; sin umbral de corriente, el texto no lo menciona. |
| CA-CHAT-31 | (BE) Alarmas de fase: una activa que empezó antes del periodo y una resuelta dentro de él cuentan; una resuelta antes del periodo no; las alarmas de Falcon (`NO_VOLTAGE`) nunca. |
| CA-CHAT-32 | (BE) Sobrecarga, desbalance o alarmas de fase sin ninguna lectura de SMAC en el periodo → `NO_DATA`, sin cifras. |
| CA-CHAT-33 | (BE) El Excel con `device=smac` tiene la hoja "SMAC por nodo" con el mismo total que CA-CHAT-27. |
| CA-CHAT-34 | (BE) "¿Qué fallas hubo hoy?" sugiere las aperturas y las alarmas de fase de hoy; "¿Cuántos Falcons hay?" sugiere "¿Cuántos SMAC hay en mi red?"; "no entendido" sugiere al menos una pregunta de SMAC; ninguna respuesta pasa de 4 chips. |

### 13.4 Sugerencias de SMAC (v1.4)

Las preguntas de SMAC deben poder descubrirse desde los chips, igual que las de Falcon:

| Dónde | Chips |
| --- | --- |
| Ventana vacía (FE-C07) | Los 6 de FE-C07. |
| `NO_ENTENDIDO` y lugar no encontrado (máximo 4) | "¿Cuántos Falcons hay en mi red?", "¿Cuántos SMAC hay en mi red?", "¿Qué fallas hubo hoy?", "¿Qué transformadores tuvieron sobrecarga hoy?". |
| Respuesta de dispositivo de Falcon | Además de los suyos, la misma pregunta para SMAC (en el mismo lugar). |
| Respuesta de dispositivo de SMAC o de todos | Además de los suyos, "¿Qué transformadores tuvieron sobrecarga hoy en …?". |
| `FALLAS_PERIODO` y `APERTURAS_PERIODO` (también con `NO_DATA`) | La otra de las dos y "¿Qué alarmas de fase hubo … en …?", con el mismo periodo y lugar. |
| Sobrecarga, desbalance y alarmas de fase (también con `NO_DATA`) | Las otras dos y "¿Qué SMAC están inactivos en …?". |

Nunca más de 4 chips por respuesta (`suggestions`, 7.2).

---

## Historial

| Versión | Fecha | Cambio |
| --- | --- | --- |
| 1.0 | 2026-12-13 | Primera versión. Asistente por reglas para las 8 preguntas del equipo, con plan de 6 horas y revisión de viabilidad. |
| 1.1 | 2026-12-14 | Resultados de la revisión de viabilidad (11.1.1). Normalización y palabras de tipo ajustadas a los nombres reales, refinamiento por jerarquía, fallas y aperturas desde `HistoryService`, consulta de existencia de datos. DC-10 a DC-13, CA-CHAT-08b. |
| 1.2 | 2026-12-14 | Ajustes de B7 (prueba con 25 frases): regla 2b para rankings, `nodos` en plural en la regla 5, `dispositiv`/`equipo` como sinónimos de Falcon, `del mes`/`de la semana`, subestación sin `S/E`. |
| 1.4 | 2026-12-14 | 13.4: chips de SMAC (iniciales, no entendido y seguimiento de cada respuesta). FE-C07 pasa a 6 chips. CA-CHAT-34. |
| 1.3 | 2026-12-14 | Sección 13: preguntas de dispositivo para SMAC (tipo de dispositivo, `DEVICES_BY_NODE_SQL`, Excel `devices-by-node`) y tres intenciones de transformador: sobrecarga, desbalance y alarmas de fase. Intenciones de Falcon renombradas a dispositivo. DC-14, DC-15, CA-CHAT-25 a 33. |
