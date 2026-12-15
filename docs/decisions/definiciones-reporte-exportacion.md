# DEC-EXP · Definiciones del encabezado y filas de los reportes exportados

| Campo | Valor |
| --- | --- |
| Estado | **Confirmado por Colbits** (WhatsApp, 15 dic 2026), salvo lo marcado como pendiente |
| Requisitos | F-64, F-74, F-76 a F-80 · RF-INF-01 a RF-INF-05 · Scope v6.0 §3.4 |
| Código | `backend/src/faults/report/` (SCRUM-327, SCRUM-329) · `fault-indicators.service.ts` · `fault-duration-filter.ts` |
| Reemplaza | Los textos "Provisional" de `DATA_COVERAGE_DEFINITION`, `REPORT_ROW_DEFINITION` e `INDICATORS_RULE` |

---

## 1. Cobertura de datos (encabezado) — RF-INF-03, F-78

### Confirmado por Colbits
- Cobertura = tiempo con dato ÷ tiempo esperado del periodo, sumando los dispositivos dentro del alcance del usuario.
- Un registro cuenta como "dato presente" hasta que se supera el umbral de inactividad (Falcon 9 h, SMAC 3 h, configurables).
- **Dos valores separados**: Falcon y SMAC.
- Cada dispositivo cuenta solo desde que está asignado (empieza a operar).
- Ejemplo: 10 Falcon durante 30 días, uno apagado 15 días → 95 %.

### Lo que ya hace el código (`data-coverage.ts`, `coverage-queries.ts`)
- La regla de "dato presente" es la misma que la de los periodos de inactividad (`device/inactivity-periods.ts`, F-38/F-42). No hay una tabla compartida: ambos calculan desde los registros con la misma regla.
- El registro SMAC puede venir de cualquiera de sus tres tablas (TD-07). Los registros se leen por `custom_id` (F-75), así que cambiar el hardware no cuenta como falta de datos.
- La ventana termina en `min(hasta, hora de generación)`: un periodo que incluye el futuro no se castiga.
- N/D cuando no hay dispositivos o el periodo aún no empieza. Una cifra con un decimal.
- Hoy cuenta los elementos instalados ahora (`current_hw_id` no nulo) durante **todo** el periodo.

### Inicio de cada dispositivo sin historial de asignaciones

No se puede crear una tabla de historial de asignaciones (DOC-03), así que el inicio se deduce de los registros, que se guardan por `custom_id` y no cambian con el reemplazo del hardware:

| Caso | Desde cuándo cuenta | Hasta cuándo cuenta |
| --- | --- | --- |
| Tiene algún registro anterior a `desde − umbral` | Inicio del periodo (como hoy) | Fin de la ventana |
| No tiene registros anteriores, pero sí dentro del periodo | Su primer registro (no se cobra el tramo anterior) | Fin de la ventana |
| Nunca ha reportado | `created_at` de `fuses` / `trafos`, si cae dentro del periodo; si no, el inicio del periodo | Fin de la ventana |
| Ya no está instalado (`current_hw_id` nulo) pero tiene registros en el periodo | Según las filas anteriores | Su último registro + umbral (se deduce que se retiró) |

Implementación: la consulta actual ya devuelve el primer registro de cada dispositivo en `[desde − umbral, fin]`. Solo falta, por dispositivo, un `EXISTS` de algún registro anterior a `desde − umbral` (no hace falta buscar el primero de toda la historia). Verificar que use los índices por `custom_id` en `falcon_values` y en las tres tablas SMAC.

Límites conocidos:
- Un dispositivo que se instala y pasa un tiempo sin reportar no se cobra ese silencio inicial; su cobertura sale algo más alta de lo real.
- El uso de `created_at` supone que es la fecha de alta en el sistema de Colbits y no la fecha de una migración. **Confirmar con Colbits** (P-1).

Periodos de reporte: los presets son última semana, último mes, últimos 6 meses y último año, además del rango personalizado (F-64), que puede ser de un día. En periodos cortos un alta a mitad del periodo es menos frecuente, pero cuando ocurre pesa más: un Falcon instalado a mediodía en un reporte de un día bajaría su cobertura al 50 % sin esta regla.

### Cambios pendientes
| # | Cambio | Esfuerzo |
| --- | --- | --- |
| C-1 | Devolver y mostrar dos porcentajes (Falcon y SMAC) en lugar de uno. `DataCoverage` pasa a tener `falcon` y `smac`, cada uno con `percent`, `devices` y segundos. | Bajo |
| C-2 | Inicio y fin de cada dispositivo según la tabla anterior: `EXISTS` previo, `created_at` para los que nunca reportaron, inclusión de retirados con registros en el periodo. Tests nuevos para los cuatro casos. | Medio |
| C-3 | Texto final de la definición: "% del tiempo con datos de los dispositivos del alcance, desde que cada uno empieza a reportar (o desde su alta si nunca ha reportado)". Quitar `provisional: true` y "(provisional)" de las etiquetas. | Bajo |

---

## 2. Qué es una fila del reporte — RF-INF-01, F-76

### Confirmado por Colbits
- Cada fila es una **falla agrupada** (Scope §3.4): aperturas de R, S y T del mismo juego de fusibles dentro de la ventana de agrupación.
- Entran las fallas que se solapan con el periodo, aunque hayan empezado antes, con la columna **"Inició antes del periodo (sí/no)"**.
- **La duración de una falla abierta se mide hasta el momento de la consulta** (hora de generación), no hasta el fin del periodo. Coincide con el Scope §3.4. Es esperado que dos reportes del mismo periodo generados en momentos distintos den duraciones distintas.

### Lo que ya hace el código
- Filas = fallas agrupadas que se solapan con el periodo, ambos extremos incluidos, después del filtro de duración mínima si está activo. Orden: inicio más antiguo primero.
- Las filas salen de `GET /faults/indicators` (`indicatorsForArea`), el mismo cálculo de los KPIs de la pantalla.

### Cambios pendientes
| # | Cambio | Esfuerzo |
| --- | --- | --- |
| C-4 | `openFaultReferenceEnd(query.to, now)` hoy usa `min(fin del periodo, ahora)`. Debe usar `now`. **Afecta también la pantalla**: duración promedio y máxima, ranking de fallas más largas y el filtro de duración mínima (una falla abierta puede pasar el umbral al medirse hasta ahora). Hay que actualizar los tests de F-69/F-70. | Bajo en código, medio en tests |
| C-5 | Agregar la columna "Inició antes del periodo" (`started_at < from`) en CSV, XLSX y en la tabla del PDF. | Bajo |
| C-6 | Cambiar `REPORT_ROW_DEFINITION` e `INDICATORS_RULE` al texto final y quitar la marca provisional. | Bajo |

---


## Historial

| Fecha | Cambio |
| --- | --- |
| 2026-12-15 | Definiciones confirmadas por Colbits. |
| 2026-12-15 | Contraste con el código del backend: cambios C-1 a C-6. |
| 2026-12-15 | Inicio de cada dispositivo deducido de los registros, sin tabla de asignaciones. |
| 2026-12-15 | Se quitan las secciones de gráficas y reproducibilidad: no se igualan gráficas y filas, y es esperado que cada reporte cambie según su hora de generación. |
| 2026-12-15 | C-4, C-5 y C-6 implementados. C-4 solo en `fault-indicators.service.ts` (filas, KPIs, rankings, filtro de duración mínima); las gráficas (`HistoryService`) siguen midiendo una falla abierta hasta `min(fin, ahora)` en su filtro de duración mínima (aceptado). |
| 2026-12-15 | Cierres posteriores al periodo: la consulta de indicadores lee las aperturas (`SET`) hasta el fin del periodo y los cierres (`CLEAR`) hasta la hora de la consulta. Una falla del periodo que se cerró después aparece "Resuelta" con su duración real; solo las que siguen abiertas al generar el reporte se miden hasta ese momento. Las aperturas posteriores no se leen, así que la agrupación y la clasificación no cambian. |
| 2026-12-15 | C-1, C-2 y C-3 implementados. `DataCoverage` = `{ falcon, smac }`, cada uno con `percent`, `devices`, `expected_seconds` y `missing_seconds`; inicio y fin por dispositivo en `deviceWindow` (`data-coverage.ts`), datos de `COVERAGE_DEVICES_SQL` (`installed`, `created_at`, `has_earlier_record`). La definición impresa incluye los umbrales configurados. Sin marcas "provisional" en el reporte. Pendiente P-1 (significado de `created_at`). |