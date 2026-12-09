/**
 * SCRUM-327 · F-78: reads behind the data coverage of a history report (definition in
 * data-coverage.ts). Both queries take only authorized elements: the nodes, fuses and
 * transformers of HistoryService.resolveArea / resolveTransformerArea.
 */

/**
 * Installed devices of the area (current_hw_id set): fuses (Falcon) and transformers (SMAC).
 * $1 text[] nodes; $2 text[] authorized fuses or NULL (every fuse of the nodes); $3 text[]
 * authorized transformers or NULL. An empty $2 or $3 returns no device of that kind (fail closed).
 */
export const COVERAGE_DEVICES_SQL = `
  SELECT 'falcon' AS kind, f.custom_id
  FROM public.fuses f
  JOIN public.fuses_sets fs ON fs.id = f.fuses_set_id
  WHERE fs.node_id = ANY($1::text[])
    AND ($2::text[] IS NULL OR f.custom_id = ANY($2::text[]))
    AND f.current_hw_id IS NOT NULL
  UNION ALL
  SELECT 'smac' AS kind, t.custom_id
  FROM public.trafos t
  WHERE t.node_id = ANY($1::text[])
    AND ($3::text[] IS NULL OR t.custom_id = ANY($3::text[]))
    AND t.current_hw_id IS NOT NULL
  ORDER BY kind, custom_id
`;

export interface CoverageDeviceRow {
  kind: 'falcon' | 'smac';
  custom_id: string;
}

/**
 * Per device, its records in [from − threshold, end] compacted to the first, the last and the gaps
 * longer than the threshold between consecutive records ([previous, next] pairs, oldest first).
 * Records are read by stable custom_id (F-75): falcon_values through idx_falcon_values_custom_id;
 * the three SMAC tables (TD-07) through their left(custom_id, 10) node indexes, as in
 * node-telemetry.service.ts (the left() predicate is redundant with the custom_id match). The
 * records of the three SMAC tables form one sequence per transformer.
 * $1 text[] fuses; $2 text[] transformer node prefixes; $3 text[] transformers; $4 from;
 * $5 end; $6 Falcon threshold in seconds; $7 SMAC threshold in seconds.
 * A device without any record in that range returns no row.
 *
 * Performance (an annual whole-network report reads millions of records): the records of a device
 * are first reduced to slices one threshold wide (date_bin from from − threshold, exact
 * microsecond arithmetic, same interval as the gap comparison), keeping each slice's first and last
 * record. Two records of one slice are less than a threshold apart, so a gap longer than the
 * threshold always runs from the last record of a slice to the first record of the next non-empty
 * slice: comparing consecutive slices finds exactly the gaps that comparing consecutive records
 * finds, and the first and last records are unchanged.
 */
export const COVERAGE_RECORDS_SQL = `
  WITH records AS (
    SELECT 'falcon'::text AS kind, v.custom_id, v.recorded_at
    FROM public.falcon_values v
    WHERE v.custom_id = ANY($1::text[])
      AND v.recorded_at >= $4::timestamptz - make_interval(secs => $6::double precision)
      AND v.recorded_at <= $5::timestamptz
    UNION ALL
    SELECT 'smac'::text, v.custom_id, v.recorded_at
    FROM public.smac_vc_values v
    WHERE left(v.custom_id, 10) = ANY($2::text[])
      AND v.custom_id = ANY($3::text[])
      AND v.recorded_at >= $4::timestamptz - make_interval(secs => $7::double precision)
      AND v.recorded_at <= $5::timestamptz
    UNION ALL
    SELECT 'smac'::text, v.custom_id, v.recorded_at
    FROM public.smac_pw_values v
    WHERE left(v.custom_id, 10) = ANY($2::text[])
      AND v.custom_id = ANY($3::text[])
      AND v.recorded_at >= $4::timestamptz - make_interval(secs => $7::double precision)
      AND v.recorded_at <= $5::timestamptz
    UNION ALL
    SELECT 'smac'::text, v.custom_id, v.recorded_at
    FROM public.smac_pf_values v
    WHERE left(v.custom_id, 10) = ANY($2::text[])
      AND v.custom_id = ANY($3::text[])
      AND v.recorded_at >= $4::timestamptz - make_interval(secs => $7::double precision)
      AND v.recorded_at <= $5::timestamptz
  ),
  thresholds AS (
    SELECT r.kind,
           r.custom_id,
           r.recorded_at,
           make_interval(secs => CASE r.kind WHEN 'falcon' THEN $6::double precision
                                             ELSE $7::double precision END) AS threshold
    FROM records r
  ),
  slices AS (
    SELECT t.kind,
           t.custom_id,
           t.threshold,
           min(t.recorded_at) AS first_at,
           max(t.recorded_at) AS last_at
    FROM thresholds t
    GROUP BY t.kind,
             t.custom_id,
             t.threshold,
             date_bin(t.threshold, t.recorded_at, $4::timestamptz - t.threshold)
  ),
  ordered AS (
    SELECT s.kind,
           s.custom_id,
           s.threshold,
           s.first_at,
           s.last_at,
           lag(s.last_at) OVER (PARTITION BY s.kind, s.custom_id ORDER BY s.first_at) AS previous_at
    FROM slices s
  )
  SELECT o.kind,
         o.custom_id,
         min(o.first_at) AS first_at,
         max(o.last_at) AS last_at,
         COALESCE(
           jsonb_agg(jsonb_build_array(o.previous_at, o.first_at) ORDER BY o.first_at)
             FILTER (WHERE o.first_at - o.previous_at > o.threshold),
           '[]'::jsonb
         ) AS gaps
  FROM ordered o
  GROUP BY o.kind, o.custom_id
  ORDER BY o.kind, o.custom_id
`;

export interface CoverageRecordsRow {
  kind: 'falcon' | 'smac';
  custom_id: string;
  first_at: Date | string;
  last_at: Date | string;
  /** [previous, next] ISO instants, oldest first. */
  gaps: Array<[string, string]>;
}
