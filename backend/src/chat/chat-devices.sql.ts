/**
 * SPEC-CHAT §6.3, §13.1 and DC-13 · The only SQL of the chat module. Every statement is a SELECT
 * (read-only, F-87) and receives node names that are already inside the user scope and the area.
 */

/**
 * §6.3 and §13.1: installed devices per node ($1 text[] node names; $2 text[] kinds to read,
 * 'FALCON' and/or 'SMAC'). An installed Falcon is a distinct `fuses.current_hw_id` (DI-04); an
 * installed SMAC a distinct `trafos.current_hw_id`. Count, node count, list and Excel all come from
 * this one read, so the answers agree. `source_id` is the fuse or the transformer (custom_id).
 */
export const DEVICES_BY_NODE_SQL = `
  SELECT 'FALCON'         AS kind,
         n.name           AS node_name,
         c.name           AS circuit_name,
         s.name           AS substation_name,
         f.custom_id      AS source_id,
         f.current_hw_id  AS hw_id
  FROM   public.fuses f
  JOIN   public.fuses_sets fs ON fs.id = f.fuses_set_id
  JOIN   public.nodes n       ON n.name = fs.node_id
  JOIN   public.circuits c    ON c.id = n.circuit_id
  JOIN   public.substations s ON s.id = c.substation_id
  WHERE  f.current_hw_id IS NOT NULL
    AND  n.name = ANY($1::text[])
    AND  'FALCON' = ANY($2::text[])
  UNION ALL
  SELECT 'SMAC',
         n.name,
         c.name,
         s.name,
         t.custom_id,
         t.current_hw_id
  FROM   public.trafos t
  JOIN   public.nodes n       ON n.name = t.node_id
  JOIN   public.circuits c    ON c.id = n.circuit_id
  JOIN   public.substations s ON s.id = c.substation_id
  WHERE  t.current_hw_id IS NOT NULL
    AND  n.name = ANY($1::text[])
    AND  'SMAC' = ANY($2::text[])
  ORDER  BY node_name, kind, source_id
`;

export interface DeviceRow {
  kind: 'FALCON' | 'SMAC';
  node_name: string;
  circuit_name: string;
  substation_name: string;
  source_id: string;
  hw_id: string;
}

/**
 * DC-13 (F-88): whether the area has any record in [$2, $3): a Falcon reading or an alarm of one
 * of its fuses. $1 text[] node names; $4 text[] authorized fuses (custom_id) or NULL for every fuse
 * of the nodes (HistoryArea.fuses). Answers only "is there data?", so "no data" is never shown as
 * zero faults.
 */
export const AREA_HAS_RECORDS_SQL = `
  WITH area_fuses AS (
    SELECT f.custom_id
    FROM public.fuses f
    JOIN public.fuses_sets fs ON fs.id = f.fuses_set_id
    WHERE fs.node_id = ANY($1::text[])
      AND ($4::text[] IS NULL OR f.custom_id = ANY($4::text[]))
  )
  SELECT (
    EXISTS (
      SELECT 1 FROM public.falcon_values v
      WHERE v.custom_id IN (SELECT custom_id FROM area_fuses)
        AND v.recorded_at >= $2::timestamptz AND v.recorded_at < $3::timestamptz
    )
    OR EXISTS (
      SELECT 1 FROM public.alarms a
      WHERE a.custom_id IN (SELECT custom_id FROM area_fuses)
        AND a.recorded_at >= $2::timestamptz AND a.recorded_at < $3::timestamptz
    )
  ) AS has_records
`;

/**
 * §5.1: the place catalog, one row per in-scope node ($1 text[], already filtered with
 * applyNodeScope) with its circuit, substation and zone.
 */
export const CATALOG_SQL = `
  SELECT n.name AS node_name,
         c.id   AS circuit_id,    c.name AS circuit_name,
         s.id   AS substation_id, s.code AS substation_code, s.name AS substation_name,
         z.id   AS zone_id,       z.name AS zone_name
  FROM public.nodes n
  JOIN public.circuits c    ON c.id = n.circuit_id
  JOIN public.substations s ON s.id = c.substation_id
  JOIN public.zones z       ON z.id = s.zone_id
  WHERE n.name = ANY($1::text[])
  ORDER BY z.id, s.id, c.id, n.name
`;

/** DC-13: node of each fuse set ($1 text[] node names), to place a fault (FuseFault.fusesSetId). */
export const FUSE_SET_NODES_SQL = `
  SELECT fs.id AS fuses_set_id, fs.node_id
  FROM public.fuses_sets fs
  WHERE fs.node_id = ANY($1::text[])
`;

export interface FuseSetNodeRow {
  fuses_set_id: number | string;
  node_id: string;
}
